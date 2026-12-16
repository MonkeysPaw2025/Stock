/**
 * What leaves the device once the user agrees, and what never does. Pure.
 *
 * The consent sheet and the settings screen both show this list; it is written once so the two
 * cannot drift. Keep it in step with what the request builders send: `prepareUpload` (photos,
 * metadata removed), `toGarmentSummaries` (attributes and usage), `toProfileSummary`, and
 * `contextForRequest` (the forecast without the place name).
 */
import type { IconName } from '@/ui';

/** One kind of data that is sent. */
export interface ConsentItem {
  icon: IconName;
  title: string;
  body: string;
}

/** Everything that is sent, grouped the way a person thinks of it. */
export const CONSENT_SENT: readonly ConsentItem[] = [
  {
    icon: 'camera-outline',
    title: 'Photos you pick for a feature',
    body: 'A piece to tag, an outfit to check, a selfie for colour analysis. Location and camera details are removed first.',
  },
  {
    icon: 'shirt-outline',
    title: 'Wardrobe details',
    body: 'Each piece’s name, type, colours, pattern, material, fit, warmth, formality and seasons, whether it is waterproof or a favourite, and how often and how recently you wore it.',
  },
  {
    icon: 'color-palette-outline',
    title: 'Style preferences',
    body: 'How you dress, your style words, usual fit, liked and avoided colours, and your palette.',
  },
  {
    icon: 'chatbubble-ellipses-outline',
    title: 'The day and what you ask',
    body: 'The date, the occasion, the forecast without the name of the place, and your messages to the stylist.',
  },
];

/** What is never sent, as the end of a sentence: "What stays on this device: ...". */
export const CONSENT_KEPT =
  'Wardrobe photos you have not picked, prices, brands, notes, your name and your location.';

/** When it is sent and where it goes, in one line. */
export const CONSENT_FOOTNOTE =
  'Only when you use an AI feature, never in the background. The server passes what it receives to an AI model to write the answer.';
