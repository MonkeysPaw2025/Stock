/**
 * Reads an image's pixel size (native). The size is the one the manipulator sees after it has
 * applied the photo's orientation, so crop rectangles computed from it land where expected.
 */
import { ImageManipulator } from 'expo-image-manipulator';

import { ImageError } from './images.types';

export async function measureImage(uri: string): Promise<{ width: number; height: number }> {
  const context = ImageManipulator.manipulate(uri);
  try {
    const image = await context.renderAsync();
    try {
      return { width: image.width, height: image.height };
    } finally {
      image.release();
    }
  } catch (cause) {
    throw new ImageError('processing_failed', 'That image could not be read.', { cause });
  } finally {
    context.release();
  }
}
