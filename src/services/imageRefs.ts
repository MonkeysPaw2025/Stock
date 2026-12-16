/**
 * Image references. A garment stores an opaque `imageRef` string; only the image service knows how
 * to turn it back into pixels. The scheme prefix says which platform's storage holds the image, so
 * a ref restored on another platform is recognised and resolves to "no photo" instead of failing.
 *
 *   stock-file:<name>.<ext>   a file in the app's image directory (iOS, Android). The name is
 *                             relative: absolute container paths change between app updates.
 *   stock-idb:<key>           a blob in IndexedDB (web).
 *
 * Refs can arrive from an imported backup, so they are untrusted input: names are matched against
 * a strict pattern and can never contain a path separator or a dot segment.
 */
import type { ImageMediaType } from '@/shared/api';

export const FILE_REF_PREFIX = 'stock-file:';
export const IDB_REF_PREFIX = 'stock-idb:';

/**
 * Where the web image store keeps its blobs: one IndexedDB object store, keyed by the part of a
 * `stock-idb:` ref after the prefix. Named here, in the pure module, so the end-to-end harness
 * can seed photos into the same place without importing the browser-only service.
 */
export const IMAGE_DATABASE = { name: 'stock-images', version: 1, store: 'images' } as const;

/** File extensions the native store writes. */
export type ImageExtension = 'jpg' | 'png' | 'webp';

/** A recognised image reference, split into its storage kind and key. */
export type ParsedImageRef = { kind: 'file'; name: string } | { kind: 'idb'; key: string };

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.(?:jpg|png|webp)$/;

/** Parses a ref. Returns `null` for anything that is not a well-formed ref of a known scheme. */
export function parseImageRef(ref: string): ParsedImageRef | null {
  if (ref.startsWith(FILE_REF_PREFIX)) {
    const name = ref.slice(FILE_REF_PREFIX.length);
    return FILE_NAME_PATTERN.test(name) ? { kind: 'file', name } : null;
  }
  if (ref.startsWith(IDB_REF_PREFIX)) {
    const key = ref.slice(IDB_REF_PREFIX.length);
    return KEY_PATTERN.test(key) ? { kind: 'idb', key } : null;
  }
  return null;
}

/** Builds the ref for a file in the native image directory. Throws on an unsafe key. */
export function makeFileImageRef(key: string, extension: ImageExtension): string {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid image key');
  return `${FILE_REF_PREFIX}${key}.${extension}`;
}

/** Builds the ref for a blob in the web image database. Throws on an unsafe key. */
export function makeIdbImageRef(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid image key');
  return `${IDB_REF_PREFIX}${key}`;
}

/** The extension a media type is stored under. */
export function extensionForMediaType(mediaType: ImageMediaType): ImageExtension {
  switch (mediaType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
  }
}

/** Narrows a MIME string reported by a platform to one the server accepts, else `null`. */
export function toImageMediaType(value: string | null | undefined): ImageMediaType | null {
  switch (value?.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'image/jpeg';
    case 'image/png':
      return 'image/png';
    case 'image/webp':
      return 'image/webp';
    default:
      return null;
  }
}
