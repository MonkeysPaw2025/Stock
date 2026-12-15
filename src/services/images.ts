/**
 * Image service, native implementation (iOS and Android). The web implementation lives in
 * `images.web.ts`; both satisfy `ImageService`.
 *
 * Photos are stored as files in a folder of the app's document directory. A ref carries only the
 * file name: the absolute path of the document directory changes between app updates on iOS, so
 * the full URI is rebuilt from `Paths.document` every time a ref is resolved.
 */
import { Directory, File, Paths } from 'expo-file-system';

import { extensionForMediaType, makeFileImageRef, parseImageRef, toImageMediaType } from './imageRefs';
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

const IMAGE_DIRECTORY_NAME = 'stock-images';

/** Resolved URIs by ref for this launch. `null` records a ref whose file is missing. */
const resolved = new Map<string, string | null>();

function imageDirectory(): Directory {
  const directory = new Directory(Paths.document, IMAGE_DIRECTORY_NAME);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

function isInCache(uri: string): boolean {
  try {
    return uri.startsWith(Paths.cache.uri);
  } catch {
    return false;
  }
}

/**
 * Frees a temporary image produced by the picker or the pipeline once it has been saved or is no
 * longer needed. Only files in the cache directory are touched; anything else is ignored.
 */
export function releaseTemporaryImage(uri: string): void {
  if (!isInCache(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The system clears the cache directory on its own; a failed delete is not worth surfacing.
  }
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

function sourceMediaType(uri: string): ReturnType<typeof toImageMediaType> {
  try {
    return toImageMediaType(new File(uri).type);
  } catch {
    return null;
  }
}

/**
 * Persists an image in app storage and returns its opaque `imageRef`.
 *
 * A `uri` source is re-encoded first (bounded size, metadata stripped, PNG kept as PNG); the
 * source file is left alone. A `payload` source is written as is.
 *
 * @throws ImageError `processing_failed` when the source cannot be decoded, `storage_failed`
 * when the file cannot be written.
 */
export async function saveImage(source: ImageSource): Promise<string> {
  const key = newId();
  if ('payload' in source) {
    const extension = extensionForMediaType(source.payload.mediaType);
    try {
      const file = new File(imageDirectory(), `${key}.${extension}`);
      file.create({ overwrite: true });
      await file.write(source.payload.base64, { encoding: 'base64' });
      const ref = makeFileImageRef(key, extension);
      resolved.set(ref, file.uri);
      return ref;
    } catch (cause) {
      throw new ImageError('storage_failed', 'The photo could not be saved.', { cause });
    }
  }

  const rendered = await renderForStorage(source.uri, sourceMediaType(source.uri));
  const extension = extensionForMediaType(rendered.mediaType);
  try {
    const destination = new File(imageDirectory(), `${key}.${extension}`);
    const temporary = new File(rendered.uri);
    await temporary.move(destination, { overwrite: true });
    const ref = makeFileImageRef(key, extension);
    resolved.set(ref, destination.uri);
    return ref;
  } catch (cause) {
    releaseTemporaryImage(rendered.uri);
    throw new ImageError('storage_failed', 'The photo could not be saved.', { cause });
  }
}

function resolveNow(ref: string): string | null {
  const cached = resolved.get(ref);
  if (cached !== undefined) return cached;
  const parsed = parseImageRef(ref);
  let uri: string | null = null;
  if (parsed?.kind === 'file') {
    try {
      const file = new File(new Directory(Paths.document, IMAGE_DIRECTORY_NAME), parsed.name);
      uri = file.exists ? file.uri : null;
    } catch {
      uri = null;
    }
  }
  resolved.set(ref, uri);
  return uri;
}

/**
 * Deletes a stored image. Unknown refs, refs from another platform and files that are already
 * gone are ignored; this never throws.
 */
export async function deleteImage(ref: string): Promise<void> {
  resolved.delete(ref);
  const parsed = parseImageRef(ref);
  if (parsed?.kind !== 'file') return;
  try {
    const file = new File(new Directory(Paths.document, IMAGE_DIRECTORY_NAME), parsed.name);
    if (file.exists) file.delete();
  } catch {
    // A file that cannot be removed only wastes space; the garment is gone either way.
  }
}

/**
 * Turns an `imageRef` into a URI an `<Image>` can load, or `null` when the ref is malformed,
 * belongs to another platform, or its file no longer exists.
 */
export async function resolveImage(ref: string): Promise<string | null> {
  return resolveNow(ref);
}

/**
 * Hook form of {@link resolveImage}. Returns `null` for a `null` ref and for anything that does
 * not resolve, in which case the UI draws its placeholder glyph.
 */
export function useImageUri(ref: string | null): string | null {
  return ref === null ? null : resolveNow(ref);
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
