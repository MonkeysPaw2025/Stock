/**
 * Picking and processing images. Shared by the native and web image services: the picker and the
 * manipulator both have web implementations, so only storage differs per platform.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { MAX_IMAGE_BASE64_LENGTH, UPLOAD_MAX_EDGE_PX } from '@/shared/api';
import type { BoundingBox, ImageMediaType } from '@/shared/api';

import { cropRectForBox, fitWithin } from './imageGeometry';
import type { PixelRect } from './imageGeometry';
import { toImageMediaType } from './imageRefs';
import { measureImage } from './imageSize';
import { ImageError } from './images.types';
import type {
  PickedImage,
  PickFromLibraryOptions,
  PreparedUpload,
  PrepareUploadOptions,
} from './images.types';

const DEFAULT_PICK_LIMIT = 10;
const MAX_PICK_LIMIT = 20;
const MIN_EDGE_PX = 64;
/** JPEG qualities tried in order until the payload fits under the server's size limit. */
const UPLOAD_QUALITIES = [0.82, 0.6, 0.4] as const;
const CROP_QUALITY = 0.9;
const STORAGE_QUALITY = 0.9;
/** Default breathing room around a detected garment, as a fraction of its box. */
const DEFAULT_CROP_PADDING = 0.04;

interface RenderOptions {
  crop: PixelRect | null;
  maxEdge: number;
  format: 'jpeg' | 'png';
  quality: number;
  base64: boolean;
}

interface RenderedImage {
  uri: string;
  width: number;
  height: number;
  base64: string | null;
}

function toPicked(asset: ImagePicker.ImagePickerAsset): PickedImage {
  return {
    uri: asset.uri,
    width: Number.isFinite(asset.width) ? asset.width : 0,
    height: Number.isFinite(asset.height) ? asset.height : 0,
    mediaType: toImageMediaType(asset.mimeType),
  };
}

async function libraryFailure(cause: unknown): Promise<ImageError> {
  try {
    const permission = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (!permission.granted && permission.status === ImagePicker.PermissionStatus.DENIED) {
      return new ImageError(
        'permission_denied',
        'Photo access is off. Allow it in Settings to choose photos.',
        {
          canAskAgain: permission.canAskAgain,
          cause,
        },
      );
    }
  } catch {
    // The permission check is only there to explain the failure; fall through to the generic one.
  }
  return new ImageError('unavailable', 'The photo library could not be opened.', { cause });
}

/** Frees a picked photo that will not be used. Only the web hands out URLs that need it. */
function releaseUnused(uri: string): void {
  if (uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(uri);
  }
}

/**
 * Opens the system photo picker.
 *
 * @returns The chosen photos, or an empty array when the user cancels.
 * @throws ImageError `permission_denied` when photo access is denied, `unavailable` when the
 * picker cannot be shown.
 */
export async function pickFromLibrary(options: PickFromLibraryOptions = {}): Promise<PickedImage[]> {
  const multiple = options.multiple ?? false;
  const requested = Math.floor(options.limit ?? DEFAULT_PICK_LIMIT);
  const limit = multiple
    ? Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), MAX_PICK_LIMIT)
    : 1;

  let result: ImagePicker.ImagePickerResult;
  try {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: multiple,
      selectionLimit: limit,
      quality: 1,
      exif: false,
      base64: false,
    });
  } catch (cause) {
    throw await libraryFailure(cause);
  }
  if (result.canceled) return [];
  // The web picker ignores `selectionLimit`, so enforce it here as well, and say when it cut.
  const leftOut = result.assets.slice(limit);
  if (leftOut.length > 0) {
    for (const asset of leftOut) releaseUnused(asset.uri);
    options.onLeftOut?.(leftOut.length);
  }
  return result.assets.slice(0, limit).map(toPicked);
}

/**
 * Opens the camera (a capture file input on mobile web) for a single photo.
 *
 * @returns The photo, or `null` when the user cancels.
 * @throws ImageError `permission_denied` when camera access is denied, `unavailable` when there
 * is no usable camera.
 */
export async function takePhoto(): Promise<PickedImage | null> {
  let permission: ImagePicker.CameraPermissionResponse;
  try {
    permission = await ImagePicker.requestCameraPermissionsAsync();
  } catch (cause) {
    throw new ImageError('unavailable', 'The camera is not available on this device.', { cause });
  }
  if (!permission.granted) {
    throw new ImageError('permission_denied', 'Camera access is off. Allow it in Settings to take photos.', {
      canAskAgain: permission.canAskAgain,
    });
  }

  let result: ImagePicker.ImagePickerResult;
  try {
    result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
      exif: false,
      base64: false,
    });
  } catch (cause) {
    throw new ImageError('unavailable', 'The camera is not available on this device.', { cause });
  }
  if (result.canceled) return null;
  const asset = result.assets[0];
  return asset ? toPicked(asset) : null;
}

/**
 * Decodes `uri`, optionally crops it, bounds its longest edge and re-encodes it. Re-encoding also
 * drops EXIF metadata (including GPS position) and turns HEIC into a format every platform reads.
 */
async function renderImage(uri: string, options: RenderOptions): Promise<RenderedImage> {
  // Without a crop the bound is applied while decoding, so a 48 MP photo is never held in memory
  // at full size. A crop needs the full-size pixels first.
  const context = options.crop
    ? ImageManipulator.manipulate(uri)
    : ImageManipulator.manipulate(uri, { maxWidth: options.maxEdge, maxHeight: options.maxEdge });
  try {
    if (options.crop) {
      context.crop(options.crop);
      const target = fitWithin(options.crop.width, options.crop.height, options.maxEdge);
      if (target.width < options.crop.width || target.height < options.crop.height) context.resize(target);
    }
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({
        format: options.format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG,
        compress: options.quality,
        base64: options.base64,
      });
      return { uri: saved.uri, width: saved.width, height: saved.height, base64: saved.base64 ?? null };
    } finally {
      image.release();
    }
  } catch (cause) {
    if (cause instanceof ImageError) throw cause;
    throw new ImageError('processing_failed', 'That image could not be processed.', { cause });
  } finally {
    context.release();
  }
}

function clampEdge(maxEdge: number | undefined): number {
  const requested = Math.floor(maxEdge ?? UPLOAD_MAX_EDGE_PX);
  if (!Number.isFinite(requested)) return UPLOAD_MAX_EDGE_PX;
  return Math.min(Math.max(requested, MIN_EDGE_PX), UPLOAD_MAX_EDGE_PX);
}

/**
 * Implementation of `prepareUpload`, shared by both platforms.
 *
 * @param releaseTemporary Platform hook that frees a rendered image that turned out too large.
 */
export async function prepareUploadWith(
  releaseTemporary: (uri: string) => void,
  uri: string,
  options: PrepareUploadOptions = {},
): Promise<PreparedUpload> {
  const maxEdge = clampEdge(options.maxEdge);
  let crop: PixelRect | null = null;
  if (options.crop) {
    const size = await measureImage(uri);
    crop = cropRectForBox(options.crop, size.width, size.height);
    if (!crop) throw new ImageError('processing_failed', 'That part of the image is empty.');
  }

  for (const quality of UPLOAD_QUALITIES) {
    const rendered = await renderImage(uri, { crop, maxEdge, format: 'jpeg', quality, base64: true });
    if (
      rendered.base64 !== null &&
      rendered.base64.length >= 16 &&
      rendered.base64.length <= MAX_IMAGE_BASE64_LENGTH
    ) {
      return {
        payload: { base64: rendered.base64, mediaType: 'image/jpeg' },
        uri: rendered.uri,
        width: rendered.width,
        height: rendered.height,
      };
    }
    releaseTemporary(rendered.uri);
    if (rendered.base64 === null || rendered.base64.length < 16) {
      throw new ImageError('processing_failed', 'That image could not be processed.');
    }
  }
  throw new ImageError('too_large', 'That photo is too large to send. Try a smaller one.');
}

/**
 * Cuts one detected garment out of a photo.
 *
 * @param box Normalised box, as returned by garment analysis for the uploaded image.
 * @param paddingFraction Extra margin on each side as a fraction of the box (default 4%).
 * @returns A temporary JPEG of the crop.
 * @throws ImageError `processing_failed` when the image cannot be read or the box is empty.
 */
export async function cropToBox(
  uri: string,
  box: BoundingBox,
  paddingFraction: number = DEFAULT_CROP_PADDING,
): Promise<PickedImage> {
  const size = await measureImage(uri);
  const crop = cropRectForBox(box, size.width, size.height, paddingFraction);
  if (!crop) throw new ImageError('processing_failed', 'That part of the image is empty.');
  const rendered = await renderImage(uri, {
    crop,
    maxEdge: UPLOAD_MAX_EDGE_PX,
    format: 'jpeg',
    quality: CROP_QUALITY,
    base64: false,
  });
  return { uri: rendered.uri, width: rendered.width, height: rendered.height, mediaType: 'image/jpeg' };
}

/**
 * Re-encodes an image for long-term storage: bounded size, no metadata, JPEG unless the source is
 * a PNG (cut-outs keep their transparency).
 */
export async function renderForStorage(
  uri: string,
  sourceMediaType: ImageMediaType | null,
): Promise<{ uri: string; mediaType: ImageMediaType }> {
  const format = sourceMediaType === 'image/png' ? 'png' : 'jpeg';
  const rendered = await renderImage(uri, {
    crop: null,
    maxEdge: UPLOAD_MAX_EDGE_PX,
    format,
    quality: STORAGE_QUALITY,
    base64: false,
  });
  return { uri: rendered.uri, mediaType: format === 'png' ? 'image/png' : 'image/jpeg' };
}
