/**
 * End-to-end privacy checks: the whole server (HTTP layer, image pipeline, real Anthropic adapter)
 * with only the SDK client stubbed, so the assertions are about the request the provider would
 * actually receive.
 */
import type Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { API_ROUTES, UPLOAD_MAX_EDGE_PX, type ImageMediaType, type ImagePayload } from '../src/shared/api';
import { createAnthropicStylist, type StylistModelClient } from './ai/anthropic';
import { SYSTEM_PROMPTS } from './ai/prompts';
import { createApp } from './app';
import { DEFAULT_MODEL } from './config';
import type { RequestLogEntry } from './context';
import { WARDROBE, payload, testConfig } from './testSupport';

type StreamParams = Parameters<StylistModelClient['beta']['messages']['stream']>[0];

/** Strings planted in the upload's metadata. None of them may leave the server. */
const SECRETS = [
  '12 Secret Street',
  'Private Person',
  'do-not-leak',
  'PrivatePhone 15',
  'secret-xmp-subject',
  'secret-png-comment',
] as const;

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:subject="secret-xmp-subject"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/** A photo carrying what a phone camera writes: EXIF with a GPS position, XMP, an ICC profile, a rotation. */
async function photoWithMetadata(format: 'jpeg' | 'png' | 'webp'): Promise<Buffer> {
  return sharp({ create: { width: 120, height: 80, channels: 3, background: '#335577' } })
    .withMetadata({ orientation: 6 })
    .withIccProfile('p3')
    .withExifMerge({
      IFD0: {
        ImageDescription: 'Bedroom at 12 Secret Street',
        Artist: 'Private Person',
        Copyright: 'do-not-leak',
        Model: 'PrivatePhone 15',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '51/1 30/1 26/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '0/1 7/1 39/1',
      },
    })
    .withXmp(XMP)
    .toFormat(format)
    .toBuffer();
}

/** Whether the bytes hold an EXIF GPS directory pointer (tag 0x8825), in either byte order. */
const hasGpsPointer = (bytes: Buffer): boolean =>
  bytes.includes(Buffer.from([0x88, 0x25, 0x00, 0x04])) ||
  bytes.includes(Buffer.from([0x25, 0x88, 0x04, 0x00]));

const MEDIA_TYPES: Record<'jpeg' | 'png' | 'webp', ImageMediaType> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** The SDK client replaced by a recorder that ends every call as a refusal (no reply to fabricate). */
function recordingClient(): { client: StylistModelClient; requests: StreamParams[] } {
  const requests: StreamParams[] = [];
  const refusal = {
    id: 'msg_test',
    container: null,
    content: [],
    context_management: null,
    diagnostics: null,
    model: DEFAULT_MODEL,
    role: 'assistant',
    stop_details: null,
    stop_reason: 'refusal',
    stop_sequence: null,
    type: 'message',
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      fallback_credit: null,
      inference_geo: null,
      input_tokens: 1,
      iterations: null,
      output_tokens: 0,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: 'standard',
      speed: null,
    },
  } satisfies Anthropic.Beta.BetaMessage;
  const client: StylistModelClient = {
    beta: {
      messages: {
        stream(params) {
          requests.push(params);
          return { on: () => undefined, finalMessage: () => Promise.resolve(refusal) };
        },
      },
    },
  };
  return { client, requests };
}

/** Every image block of a request, decoded. */
function sentImages(params: StreamParams): Buffer[] {
  return params.messages.flatMap((message) =>
    typeof message.content === 'string' || message.content === undefined
      ? []
      : message.content.flatMap((block) => {
          if (block.type !== 'image') return [];
          if (block.source.type !== 'base64') throw new Error('expected an inline image');
          expect(block.source.media_type).toBe('image/jpeg');
          return [Buffer.from(block.source.data, 'base64')];
        }),
  );
}

describe('what a photo upload sends to the model provider', () => {
  const photoRoutes = (image: ImagePayload): [path: string, body: unknown, images: number][] => [
    [API_ROUTES.analyzeGarments, { image }, 1],
    [API_ROUTES.outfitCheck, { image, context: null, profile: null }, 1],
    [API_ROUTES.outfitBattle, { imageA: image, imageB: image, context: null }, 2],
    [API_ROUTES.colorAnalysis, { image }, 1],
    [API_ROUTES.shopAdvice, { image, garments: WARDROBE, profile: null }, 1],
  ];

  it.each(['jpeg', 'png', 'webp'] as const)(
    'carries no EXIF, GPS, XMP or ICC data from a %s upload, on any photo route',
    async (format) => {
      const upload = await photoWithMetadata(format);
      // The fixture really does carry the metadata, GPS included.
      const before = await sharp(upload).metadata();
      expect(before.exif).toBeDefined();
      expect(before.icc).toBeDefined();
      expect(before.orientation).toBe(6);
      expect(hasGpsPointer(upload)).toBe(true);
      expect(upload.includes('12 Secret Street')).toBe(true);

      const { client, requests } = recordingClient();
      const logs: RequestLogEntry[] = [];
      const app = createApp({
        ai: createAnthropicStylist({ client, model: DEFAULT_MODEL, refusalFallback: true }),
        config: testConfig(),
        log: (entry) => logs.push(entry),
      });

      for (const [path, body, images] of photoRoutes(payload(upload, MEDIA_TYPES[format]))) {
        requests.length = 0;
        const response = await app.request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        // The recorder refuses, so the route answers 422. What matters is what was sent upstream.
        expect(response.status, path).toBe(422);
        expect(requests, path).toHaveLength(1);
        const params = requests[0];
        if (params === undefined) throw new Error('no request recorded');

        const sent = sentImages(params);
        expect(sent, path).toHaveLength(images);
        for (const image of sent) {
          expect(image.equals(upload), `${path}: the upload itself was forwarded`).toBe(false);
          const metadata = await sharp(image).metadata();
          expect(metadata.format).toBe('jpeg');
          expect(metadata.exif, `${path}: exif`).toBeUndefined();
          expect(metadata.xmp, `${path}: xmp`).toBeUndefined();
          expect(metadata.iptc, `${path}: iptc`).toBeUndefined();
          expect(metadata.icc, `${path}: icc`).toBeUndefined();
          expect(metadata.orientation, `${path}: orientation`).toBeUndefined();
          expect(metadata.comments ?? [], `${path}: comments`).toEqual([]);
          // Upright (the stored 120 x 80 is displayed 80 x 120) and no larger than the contract's edge.
          expect({ width: metadata.width, height: metadata.height }).toEqual({ width: 80, height: 120 });
          expect(Math.max(metadata.width, metadata.height)).toBeLessThanOrEqual(UPLOAD_MAX_EDGE_PX);
          // No metadata segment of any kind: after the start marker a bare JPEG goes straight to
          // quantisation tables or a JFIF header, never to APP1 (EXIF, XMP), APP2 (ICC), APP13
          // (IPTC) or a comment.
          for (const marker of [0xe1, 0xe2, 0xed, 0xfe]) {
            expect(
              image.includes(Buffer.from([0xff, marker])),
              `${path}: segment ff${marker.toString(16)}`,
            ).toBe(false);
          }
          for (const secret of [...SECRETS, 'Exif', 'xpacket', 'ICC_PROFILE']) {
            expect(image.includes(secret), `${path}: image contains "${secret}"`).toBe(false);
          }
        }

        // Nothing planted in the metadata appears anywhere else in the request either.
        const wire = JSON.stringify(params);
        for (const secret of SECRETS) expect(wire.includes(secret), `${path}: "${secret}"`).toBe(false);
        expect(wire.includes(upload.toString('base64').slice(0, 200)), `${path}: raw upload`).toBe(false);
      }

      // And nothing of the photo reaches the log.
      const logged = JSON.stringify(logs);
      for (const secret of SECRETS) expect(logged.includes(secret)).toBe(false);
      expect(logged.includes(upload.toString('base64').slice(0, 64))).toBe(false);
    },
  );
});

describe('what the person-related prompts allow', () => {
  const FORBIDDEN_TOPICS = [
    'body shape',
    'weight',
    'attractiveness',
    'age',
    'ethnicity',
    'identity',
  ] as const;

  it('forbids comments on bodies and identity wherever the photo normally shows a person', () => {
    for (const task of ['checkOutfit', 'battleOutfits', 'analyzeColor'] as const) {
      const prompt = SYSTEM_PROMPTS[task];
      // One sentence that carries the prohibition and names every topic.
      const sentence = prompt
        .split(/(?<=[.!?])\s+/)
        .find((candidate) => FORBIDDEN_TOPICS.every((topic) => candidate.includes(topic)));
      expect(sentence, `${task} has no sentence naming every forbidden topic`).toBeDefined();
      expect(sentence).toMatch(/\b(never|do not)\b/i);
      expect(prompt, task).toMatch(/never try to work out who they are/i);
    }
  });

  it('keeps garment-only routes off the person altogether', () => {
    for (const task of ['analyzeGarments', 'adviseShop'] as const) {
      expect(SYSTEM_PROMPTS[task]).toMatch(/do not describe, assess or identify the person/i);
    }
    expect(SYSTEM_PROMPTS.chat).toMatch(/do not comment on bodies/i);
  });
});
