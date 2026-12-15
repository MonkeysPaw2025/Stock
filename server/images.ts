/**
 * Upload handling: decode, verify and re-encode images.
 *
 * `decodeUpload` proves an `ImagePayload` is what it claims to be: valid base64, magic bytes that
 * match the declared media type, and a header sharp can read within sane dimensions.
 *
 * `prepareImage` produces the only image type the AI layer accepts. Every photo is re-encoded
 * here before it can leave the server: auto-oriented, all metadata dropped (EXIF, GPS, XMP, ICC:
 * sharp writes none unless asked to), converted to sRGB, bounded in size, JPEG. `PreparedImage`
 * is branded, so the type system keeps an un-sanitised upload from reaching a provider.
 */
import sharp, { type Metadata, type Sharp } from 'sharp';

import { UPLOAD_MAX_EDGE_PX, type ImageMediaType, type ImagePayload } from '../src/shared/api';
import { badRequest } from './errors';

/**
 * Largest image (width x height) the server will decode. Uploads are meant to be at most
 * `UPLOAD_MAX_EDGE_PX` on the long edge; this leaves room for clients that skip the resize while
 * stopping decompression bombs (a tiny file that declares enormous dimensions).
 */
export const MAX_INPUT_PIXELS = 50_000_000;

const JPEG_QUALITY = 88;
/** Vision models read images in 28 px patches; the patch count is the image's token cost. */
const PATCH_PX = 28;

/** A verified upload: the decoded bytes and what the image header says. */
export interface DecodedUpload {
  readonly bytes: Buffer;
  readonly mediaType: ImageMediaType;
  /** Stored pixel size, before EXIF orientation is applied. */
  readonly width: number;
  readonly height: number;
}

declare const preparedBrand: unique symbol;

/** A sanitised JPEG that is safe to send to a model provider. Only `prepareImage` creates these. */
export interface PreparedImage {
  readonly [preparedBrand]: true;
  /** Raw base64 of the JPEG. */
  readonly base64: string;
  readonly mediaType: 'image/jpeg';
  /** Pixel size of the JPEG as sent. Model pixel coordinates refer to this size. */
  readonly width: number;
  readonly height: number;
}

/** Size limits an image is fitted into before it is sent to the model. */
export interface ImageFit {
  /** Longest edge, in pixels. */
  readonly maxEdgePx: number;
  /** Cap on `ceil(w / 28) * ceil(h / 28)`, or `null` for no cap. */
  readonly maxVisualTokens: number | null;
}

/**
 * Default fit: the contract's upload size. Models from Claude 4.7 on take such an image as is
 * (up to 2576 px and 4784 visual tokens), so no detail is lost.
 */
export const FIT_DETAIL: ImageFit = { maxEdgePx: UPLOAD_MAX_EDGE_PX, maxVisualTokens: null };

/**
 * Fit for routes that ask the model for pixel coordinates. An image over a model's limits is
 * downscaled by the provider before the model sees it, and coordinates then refer to a size we
 * do not know. Staying inside the limits of every current vision tier (1568 px, 1568 visual
 * tokens) means the image is never resized behind our back, whichever model is configured.
 */
export const FIT_COORDINATES: ImageFit = { maxEdgePx: UPLOAD_MAX_EDGE_PX, maxVisualTokens: 1568 };

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/** The media type the leading bytes belong to, or `null` when they are none of the accepted formats. */
export function sniffMediaType(bytes: Uint8Array): ImageMediaType | null {
  const startsWith = (signature: readonly number[], offset = 0): boolean =>
    bytes.length >= offset + signature.length &&
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // RIFF....WEBP
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

const SHARP_FORMATS: Record<ImageMediaType, string> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** sharp with the settings every untrusted decode in this server uses. */
export function openUntrusted(bytes: Buffer): Sharp {
  return sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_INPUT_PIXELS });
}

/**
 * Verify an upload. `field` is the request field the image came from and is used in error messages.
 *
 * @throws HttpError `400 bad_request` when the base64 is malformed, the bytes are not the declared
 * format, the image cannot be read, or it is larger than `MAX_INPUT_PIXELS`. Messages name the
 * field and never include image data.
 */
export async function decodeUpload(payload: ImagePayload, field: string): Promise<DecodedUpload> {
  const { base64, mediaType } = payload;
  if (base64.length % 4 !== 0 || !BASE64_PATTERN.test(base64)) {
    throw badRequest(`${field}.base64 is not valid base64.`);
  }
  const bytes = Buffer.from(base64, 'base64');

  const sniffed = sniffMediaType(bytes);
  if (sniffed === null) throw badRequest(`${field} is not a JPEG, PNG or WebP image.`);
  if (sniffed !== mediaType) throw badRequest(`${field}.mediaType does not match the image data.`);

  let metadata: Metadata;
  try {
    metadata = await openUntrusted(bytes).metadata();
  } catch {
    throw badRequest(`${field} could not be read as an image.`);
  }
  if (metadata.format !== SHARP_FORMATS[mediaType]) {
    throw badRequest(`${field}.mediaType does not match the image data.`);
  }
  const { width, height } = metadata;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw badRequest(`${field} could not be read as an image.`);
  }
  if (width * height > MAX_INPUT_PIXELS) throw badRequest(`${field} has too many pixels.`);
  return { bytes, mediaType, width, height };
}

/**
 * The size to send an image at so that it fits `fit` and keeps its aspect ratio. Never enlarges.
 * With a token cap this follows the provider's own resize rule (largest size whose 28 px patch
 * grid fits both limits), so the result is a size the provider will not resize again.
 */
export function fitSize(width: number, height: number, fit: ImageFit): { width: number; height: number } {
  if (height > width) {
    const flipped = fitSize(height, width, fit);
    return { width: flipped.height, height: flipped.width };
  }
  const patches = (pixels: number): number => Math.ceil(pixels / PATCH_PX);
  const fits = (w: number, h: number): boolean =>
    w <= fit.maxEdgePx &&
    h <= fit.maxEdgePx &&
    (fit.maxVisualTokens === null ||
      (patches(w) * PATCH_PX <= fit.maxEdgePx && patches(w) * patches(h) <= fit.maxVisualTokens));
  if (fits(width, height)) return { width, height };

  // Width is the long edge here. Binary search the largest width that fits; 1 px always does.
  const heightFor = (w: number): number => Math.max(1, Math.round((w * height) / width));
  let low = 1;
  let high = width;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle, heightFor(middle))) low = middle;
    else high = middle;
  }
  return { width: low, height: heightFor(low) };
}

/**
 * Verify an upload and re-encode it for the model: auto-oriented, metadata-free sRGB JPEG that
 * fits `fit`. Transparent areas are flattened onto white.
 *
 * @throws HttpError `400 bad_request` (see `decodeUpload`), also when the pixel data turns out to
 * be corrupt while decoding.
 */
export async function prepareImage(
  payload: ImagePayload,
  field: string,
  fit: ImageFit = FIT_DETAIL,
): Promise<PreparedImage> {
  const upload = await decodeUpload(payload, field);
  try {
    const oriented = openUntrusted(upload.bytes).autoOrient();
    const { autoOrient } = await oriented.metadata();
    const target = fitSize(autoOrient.width, autoOrient.height, fit);
    const { data, info } = await oriented
      .resize({ width: target.width, height: target.height, fit: 'fill', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return {
      base64: data.toString('base64'),
      mediaType: 'image/jpeg',
      width: info.width,
      height: info.height,
    } as PreparedImage;
  } catch {
    throw badRequest(`${field} could not be read as an image.`);
  }
}
