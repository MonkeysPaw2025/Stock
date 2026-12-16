/**
 * Image service, web implementation. The native implementation lives in `images.ts`; both satisfy
 * `ImageService`.
 *
 * Photos are stored as blobs in IndexedDB (localStorage is far too small for images) and handed to
 * the UI as object URLs. Object URLs pin the blob in memory until revoked, so they are tracked
 * here: a URL stays alive while a mounted `useImageUri` uses it and is revoked once enough newer
 * images have pushed it out of a small cache.
 */
import { useEffect, useState } from 'react';

import { IMAGE_DATABASE, makeIdbImageRef, parseImageRef, toImageMediaType } from './imageRefs';
import { cropToBox, pickFromLibrary, prepareUploadWith, renderForStorage, takePhoto } from './imagePipeline';
import { ImageError } from './images.types';
import type { ImageService, ImageSource, PreparedUpload, PrepareUploadOptions } from './images.types';
import { newId } from './ids';

export { cropToBox, pickFromLibrary, takePhoto };
export { ImageError, isImageError } from './images.types';
export type {
  ImageErrorCode,
  ImageService,
  ImageSource,
  PickedImage,
  PickFromLibraryOptions,
  PreparedUpload,
  PrepareUploadOptions,
} from './images.types';

const { name: DATABASE_NAME, version: DATABASE_VERSION, store: STORE_NAME } = IMAGE_DATABASE;
/** Object URLs kept alive with no component using them, before the oldest are revoked. */
const MAX_IDLE_URLS = 120;

// ---------------------------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------------------------

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const database = request.result;
      // Another tab upgrading the schema must not be blocked by this connection.
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
    request.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  });
  databasePromise = opening;
  // A failed open must not poison every later call.
  opening.catch(() => {
    if (databasePromise === opening) databasePromise = null;
  });
  return opening;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = run(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () =>
      reject(transaction.error ?? request.error ?? new Error('IndexedDB request failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });
}

// ---------------------------------------------------------------------------------------------
// Object URL cache
// ---------------------------------------------------------------------------------------------

interface UrlEntry {
  /** `null` records a ref with no stored blob. */
  url: string | null;
  /** Mounted hooks currently showing this image. */
  users: number;
}

/** Insertion order doubles as recency: entries are re-inserted when touched. */
const urls = new Map<string, UrlEntry>();
const pending = new Map<string, Promise<string | null>>();

function touch(ref: string, entry: UrlEntry): void {
  urls.delete(ref);
  urls.set(ref, entry);
}

function revoke(entry: UrlEntry): void {
  if (entry.url !== null) URL.revokeObjectURL(entry.url);
}

function trimIdleUrls(): void {
  let idle = 0;
  for (const entry of urls.values()) if (entry.users === 0) idle += 1;
  if (idle <= MAX_IDLE_URLS) return;
  for (const [ref, entry] of urls) {
    if (idle <= MAX_IDLE_URLS) break;
    if (entry.users > 0) continue;
    revoke(entry);
    urls.delete(ref);
    idle -= 1;
  }
}

function forget(ref: string): void {
  const entry = urls.get(ref);
  if (!entry) return;
  revoke(entry);
  urls.delete(ref);
}

async function loadUrl(ref: string): Promise<string | null> {
  const parsed = parseImageRef(ref);
  if (parsed?.kind !== 'idb') return null;
  try {
    const stored: unknown = await withStore('readonly', (store) => store.get(parsed.key));
    return stored instanceof Blob ? URL.createObjectURL(stored) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * Frees a temporary image produced by the picker or the pipeline once it has been saved or is no
 * longer needed. Only `blob:` URLs are revoked; anything else is ignored.
 */
export function releaseTemporaryImage(uri: string): void {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}

/**
 * Makes an image ready for the AI server: optional crop, longest edge at most
 * `UPLOAD_MAX_EDGE_PX`, JPEG, metadata stripped. Compression is stepped down until the payload
 * fits the server's size limit.
 *
 * The returned `uri` is a temporary copy of the same JPEG (free it with
 * `releaseTemporaryImage` when done). Bounding boxes the server returns for this payload can be
 * applied to that `uri` with `cropToBox`.
 *
 * @throws ImageError `processing_failed` when the image cannot be decoded or the crop is empty,
 * `too_large` when it cannot be compressed under the limit.
 */
export function prepareUpload(uri: string, options?: PrepareUploadOptions): Promise<PreparedUpload> {
  return prepareUploadWith(releaseTemporaryImage, uri, options);
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function fetchBlob(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error(`Could not read ${uri.slice(0, 32)}`);
  return response.blob();
}

async function blobForSource(source: ImageSource): Promise<Blob> {
  if ('payload' in source) {
    try {
      return new Blob([decodeBase64(source.payload.base64)], { type: source.payload.mediaType });
    } catch (cause) {
      throw new ImageError('processing_failed', 'That image could not be read.', { cause });
    }
  }
  let sourceType: ReturnType<typeof toImageMediaType> = null;
  try {
    sourceType = toImageMediaType((await fetchBlob(source.uri)).type);
  } catch (cause) {
    throw new ImageError('processing_failed', 'That image could not be read.', { cause });
  }
  const rendered = await renderForStorage(source.uri, sourceType);
  try {
    return await fetchBlob(rendered.uri);
  } catch (cause) {
    throw new ImageError('processing_failed', 'That image could not be processed.', { cause });
  } finally {
    releaseTemporaryImage(rendered.uri);
  }
}

/**
 * Persists an image in app storage and returns its opaque `imageRef`.
 *
 * A `uri` source is re-encoded first (bounded size, metadata stripped, PNG kept as PNG); the
 * source URL is left alone. A `payload` source is stored as is.
 *
 * @throws ImageError `processing_failed` when the source cannot be decoded, `storage_failed`
 * when the browser refuses the write (private mode, quota).
 */
export async function saveImage(source: ImageSource): Promise<string> {
  const blob = await blobForSource(source);
  const key = newId();
  try {
    await withStore('readwrite', (store) => store.put(blob, key));
  } catch (cause) {
    throw new ImageError('storage_failed', 'The photo could not be saved in this browser.', { cause });
  }
  return makeIdbImageRef(key);
}

/**
 * Deletes a stored image and revokes its object URL. Unknown refs and refs from another platform
 * are ignored; this never throws.
 */
export async function deleteImage(ref: string): Promise<void> {
  forget(ref);
  pending.delete(ref);
  const parsed = parseImageRef(ref);
  if (parsed?.kind !== 'idb') return;
  try {
    await withStore('readwrite', (store) => store.delete(parsed.key));
  } catch {
    // A blob that cannot be removed only wastes quota; the garment is gone either way.
  }
}

/**
 * Turns an `imageRef` into an object URL an `<Image>` can load, or `null` when the ref is
 * malformed, belongs to another platform, or its blob no longer exists. The URL is owned by this
 * service: do not revoke it.
 */
export function resolveImage(ref: string): Promise<string | null> {
  const cached = urls.get(ref);
  if (cached) {
    touch(ref, cached);
    return Promise.resolve(cached.url);
  }
  const inFlight = pending.get(ref);
  if (inFlight) return inFlight;

  const loading = loadUrl(ref).then((url) => {
    if (pending.get(ref) !== loading) {
      // The image was deleted while it was loading.
      if (url !== null) URL.revokeObjectURL(url);
      return null;
    }
    pending.delete(ref);
    urls.set(ref, { url, users: 0 });
    trimIdleUrls();
    return url;
  });
  pending.set(ref, loading);
  return loading;
}

function retain(ref: string): () => void {
  let released = false;
  const entry = urls.get(ref);
  if (entry) entry.users += 1;
  return () => {
    if (released) return;
    released = true;
    const current = urls.get(ref);
    if (current && current.users > 0) current.users -= 1;
    trimIdleUrls();
  };
}

/**
 * Hook form of {@link resolveImage}. Returns `null` while the image loads, for a `null` ref and
 * for anything that does not resolve, in which case the UI draws its placeholder glyph. The
 * object URL is kept alive while the component is mounted and released afterwards.
 */
export function useImageUri(ref: string | null): string | null {
  const [loaded, setLoaded] = useState<{ ref: string; uri: string | null } | null>(null);

  useEffect(() => {
    if (ref === null) return undefined;
    let active = true;
    let release: (() => void) | null = null;
    void resolveImage(ref).then((uri) => {
      if (!active) return;
      release = retain(ref);
      setLoaded({ ref, uri });
    });
    return () => {
      active = false;
      release?.();
    };
  }, [ref]);

  if (ref === null) return null;
  if (loaded?.ref === ref) return loaded.uri;
  // Already resolved for another component: show it on the first frame instead of flashing.
  return urls.get(ref)?.url ?? null;
}

const service: ImageService = {
  pickFromLibrary,
  takePhoto,
  prepareUpload,
  cropToBox,
  saveImage,
  deleteImage,
  resolveImage,
  releaseTemporaryImage,
  useImageUri,
};
void service;
