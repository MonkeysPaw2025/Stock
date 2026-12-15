/**
 * Reads an image's pixel size (web). Decodes through an `<img>` element, which is what the canvas
 * based manipulator draws from, without paying for a full-size re-encode just to learn the size.
 */
import { ImageError } from './images.types';

export function measureImage(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new ImageError('unavailable', 'Images cannot be read in this environment.'));
      return;
    }
    const element = new Image();
    element.onload = () => resolve({ width: element.naturalWidth, height: element.naturalHeight });
    element.onerror = () => reject(new ImageError('processing_failed', 'That image could not be read.'));
    element.src = uri;
  });
}
