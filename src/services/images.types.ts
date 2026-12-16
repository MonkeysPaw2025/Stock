/**
 * Types shared by the native (`images.ts`) and web (`images.web.ts`) image services.
 */
import type { BoundingBox, ImageMediaType, ImagePayload } from '@/shared/api';

/** An image the user picked, photographed or that the pipeline produced. */
export interface PickedImage {
  /**
   * Where the pixels are right now: a file URI on native, an object URL on web. Temporary: pass it
   * to `saveImage` to keep it, and to `releaseTemporaryImage` once it is no longer needed.
   */
  uri: string;
  /** Pixel width, or 0 when the platform could not read it. */
  width: number;
  /** Pixel height, or 0 when the platform could not read it. */
  height: number;
  /** Encoding, when the platform reported one the server accepts. */
  mediaType: ImageMediaType | null;
}

/** Options for `pickFromLibrary`. */
export interface PickFromLibraryOptions {
  /** Let the user choose several photos. Defaults to `false`. */
  multiple?: boolean;
  /** Most photos returned when `multiple` is on. Defaults to 10, capped at 20. */
  limit?: number;
  /**
   * Called when more photos were chosen than the limit allows, with how many were left out.
   * Only the web picker can return more than it was asked for; say so to the user when it does.
   */
  onLeftOut?: (count: number) => void;
}

/** Options for `prepareUpload`. */
export interface PrepareUploadOptions {
  /** Keep only this part of the image (normalised 0..1 coordinates). */
  crop?: BoundingBox;
  /** Longest edge of the result in pixels. Defaults to and is capped at `UPLOAD_MAX_EDGE_PX`. */
  maxEdge?: number;
}

/** A downsized JPEG ready to send to the server. */
export interface PreparedUpload {
  payload: ImagePayload;
  /** Temporary URI of the same JPEG, for previews, `cropToBox` or `saveImage`. */
  uri: string;
  width: number;
  height: number;
}

/** What `saveImage` can persist. */
export type ImageSource = { uri: string } | { payload: ImagePayload };

/** Why an image operation failed. */
export type ImageErrorCode =
  /** The user (or a device policy) denied camera or photo access. */
  | 'permission_denied'
  /** The camera or picker cannot be used on this device right now. */
  | 'unavailable'
  /** The image could not be decoded, cropped or encoded. */
  | 'processing_failed'
  /** The image is still too large to upload after compression. */
  | 'too_large'
  /** Writing to or reading from app storage failed. */
  | 'storage_failed';

/** Typed failure from the image service. `message` is short and safe to show to the user. */
export class ImageError extends Error {
  readonly code: ImageErrorCode;
  /** For `permission_denied`: whether asking again can show the system prompt. */
  readonly canAskAgain: boolean;

  constructor(
    code: ImageErrorCode,
    message: string,
    options: { canAskAgain?: boolean; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ImageError';
    this.code = code;
    this.canAskAgain = options.canAskAgain ?? true;
  }
}

/** Narrows an unknown thrown value to {@link ImageError}. */
export function isImageError(value: unknown): value is ImageError {
  return value instanceof ImageError;
}

/** The public surface both platform implementations provide. */
export interface ImageService {
  pickFromLibrary(options?: PickFromLibraryOptions): Promise<PickedImage[]>;
  takePhoto(): Promise<PickedImage | null>;
  prepareUpload(uri: string, options?: PrepareUploadOptions): Promise<PreparedUpload>;
  cropToBox(uri: string, box: BoundingBox, paddingFraction?: number): Promise<PickedImage>;
  saveImage(source: ImageSource): Promise<string>;
  deleteImage(ref: string): Promise<void>;
  resolveImage(ref: string): Promise<string | null>;
  releaseTemporaryImage(uri: string): void;
  useImageUri(ref: string | null): string | null;
}
