/**
 * Shared fixtures for the server's unit tests: a config, a small wardrobe, synthetic images and a
 * recording fake `StylistAi`. Not imported by production code.
 */
import sharp from 'sharp';

import type {
  AnalyzeGarmentsResponse,
  ColorAnalysisResponse,
  GarmentSummary,
  GenerateOutfitsResponse,
  ImageMediaType,
  ImagePayload,
  OutfitBattleResponse,
  OutfitCheckResponse,
  ShopAdviceResponse,
  StylistChatResponse,
} from '../src/shared/api';
import { SUBCATEGORY_INFO, type Subcategory } from '../src/shared/taxonomy';
import type { StylistAi } from './ai/types';
import { DEFAULT_MAX_BODY_BYTES, DEFAULT_MODEL, type ServerConfig } from './config';

/** A config with rate limiting off and no token, so tests opt in to what they exercise. */
export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    model: DEFAULT_MODEL,
    apiToken: null,
    corsOrigins: [],
    rateLimitPerMinute: 0,
    maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
    trustProxy: false,
    ai: { enabled: true, credentialSource: 'api_key', refusalFallback: true },
    version: 'test',
    ...overrides,
  };
}

/** A garment summary with sensible attributes for its subcategory. */
export function garment(
  id: string,
  subcategory: Subcategory,
  overrides: Partial<GarmentSummary> = {},
): GarmentSummary {
  const info = SUBCATEGORY_INFO[subcategory];
  return {
    id,
    name: `Test ${info.label.toLowerCase()} ${id}`,
    category: info.category,
    subcategory,
    colors: [{ hex: '#1B2A49', name: 'Navy' }],
    pattern: 'solid',
    material: 'cotton',
    formality: info.defaultFormality,
    warmth: info.defaultWarmth,
    seasons: ['spring', 'autumn'],
    waterproof: false,
    fit: 'regular',
    favorite: false,
    wearCount: 3,
    lastWornDaysAgo: 10,
    ...overrides,
  };
}

/** A wardrobe that covers every structural case the outfit rules care about. */
export const WARDROBE: readonly GarmentSummary[] = [
  garment('tee', 'tshirt'),
  garment('shirt', 'shirt'),
  garment('cardigan', 'cardigan'),
  garment('jeans', 'jeans'),
  garment('chinos', 'chinos'),
  garment('dress', 'dress'),
  garment('blazer', 'blazer'),
  garment('sneakers', 'sneakers'),
  garment('loafers', 'loafers'),
  garment('belt', 'belt'),
];

/** Wrap image bytes as a request payload. */
export function payload(bytes: Buffer, mediaType: ImageMediaType): ImagePayload {
  return { base64: bytes.toString('base64'), mediaType };
}

/** A solid-colour image in the requested format. */
export async function solidImage(
  options: {
    width?: number;
    height?: number;
    color?: string;
    format?: 'jpeg' | 'png' | 'webp';
  } = {},
): Promise<Buffer> {
  const { width = 64, height = 48, color = '#2f5da8', format = 'jpeg' } = options;
  return sharp({ create: { width, height, channels: 3, background: color } })
    .toFormat(format)
    .toBuffer();
}

/** A light backdrop with a dark rectangle in the middle: the shape of a product photo. */
export async function productPhoto(
  options: { width?: number; height?: number; background?: string } = {},
): Promise<Buffer> {
  const { width = 200, height = 160, background = '#f2f0ec' } = options;
  const subject = await sharp({
    create: {
      width: Math.round(width * 0.4),
      height: Math.round(height * 0.5),
      channels: 3,
      background: '#1b2a49',
    },
  })
    .png()
    .toBuffer();
  return sharp({ create: { width, height, channels: 3, background } })
    .composite([{ input: subject, left: Math.round(width * 0.3), top: Math.round(height * 0.25) }])
    .png()
    .toBuffer();
}

/** Deterministic pseudo-random bytes (mulberry32), for busy backgrounds that do not change between runs. */
export function noiseBytes(length: number, seed = 1): Buffer {
  const bytes = Buffer.alloc(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    bytes[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
  }
  return bytes;
}

/** An image whose every pixel is noise: no uniform background anywhere. */
export async function noisePhoto(width = 120, height = 90): Promise<Buffer> {
  return sharp(noiseBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

/** Valid responses for each AI route, built on `WARDROBE` ids. */
export const SAMPLE = {
  analysis: {
    garments: [
      {
        attributes: {
          name: 'Navy crew tee',
          category: 'top',
          subcategory: 'tshirt',
          colors: [{ hex: '#1B2A49', name: 'Navy' }],
          pattern: 'solid',
          material: 'cotton',
          formality: 2,
          warmth: 1,
          seasons: ['spring', 'summer'],
          waterproof: false,
          fit: 'regular',
        },
        box: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 },
        confidence: 0.9,
      },
    ],
    note: null,
  } satisfies AnalyzeGarmentsResponse,
  outfits: {
    outfits: [
      { name: 'Easy weekend', itemIds: ['tee', 'jeans', 'sneakers'], rationale: 'Relaxed and balanced.' },
    ],
  } satisfies GenerateOutfitsResponse,
  check: {
    score: 78,
    verdict: 'almost',
    headline: 'Nearly there',
    categories: [{ key: 'color', score: 80, comment: 'Navy and white sit well together.' }],
    strengths: ['Clean palette'],
    suggestions: ['Swap the trainers for loafers'],
  } satisfies OutfitCheckResponse,
  battle: {
    winner: 'a',
    scoreA: 82,
    scoreB: 70,
    headline: 'A takes it',
    commentA: 'Sharper lines.',
    commentB: 'The trousers pool at the ankle.',
    deciding: 'The cleaner trouser break.',
  } satisfies OutfitBattleResponse,
  color: {
    season: 'deep_winter',
    undertone: 'cool',
    depth: 'deep',
    chroma: 'clear',
    palette: [
      { hex: '#1B2A49', name: 'Navy' },
      { hex: '#FAFAFA', name: 'White' },
      { hex: '#6D1A2D', name: 'Burgundy' },
      { hex: '#1F4D3A', name: 'Forest' },
    ],
    avoid: [{ hex: '#D4A017', name: 'Mustard' }],
    summary: 'Cool, clear colours tend to work best.',
  } satisfies ColorAnalysisResponse,
  shop: {
    candidate: {
      name: 'Olive field jacket',
      category: 'outerwear',
      subcategory: 'jacket',
      colors: [{ hex: '#6B6B2D', name: 'Olive' }],
      pattern: 'solid',
      material: 'canvas',
      formality: 2,
      warmth: 3,
      seasons: ['spring', 'autumn'],
      waterproof: false,
      fit: 'regular',
    },
    verdict: 'buy',
    headline: 'Fills a gap',
    reasons: ['You have no casual jacket.'],
    pairsWithIds: ['tee', 'jeans'],
    duplicateIds: [],
  } satisfies ShopAdviceResponse,
  chat: {
    reply: 'Try the navy tee with the jeans.',
    outfits: [{ name: 'Easy weekend', itemIds: ['tee', 'jeans'], rationale: 'Simple and comfortable.' }],
  } satisfies StylistChatResponse,
};

/** A `StylistAi` that returns the samples and records what it was called with. */
export interface FakeStylistAi extends StylistAi {
  /** Method name and first argument of every call, in order. */
  readonly calls: { method: keyof StylistAi; input: unknown }[];
}

/**
 * Build a fake. Each override replaces one method; the recording still happens. Overrides may
 * return values that break the contract on purpose, which is what the guard tests need.
 */
export function createFakeAi(
  overrides: Partial<{
    [Method in keyof StylistAi]: (...args: Parameters<StylistAi[Method]>) => Promise<unknown>;
  }> = {},
): FakeStylistAi {
  const calls: FakeStylistAi['calls'] = [];
  const method = <Method extends keyof StylistAi>(name: Method, sample: unknown): StylistAi[Method] => {
    const implementation = overrides[name] as ((...args: unknown[]) => Promise<unknown>) | undefined;
    const fake = async (...args: unknown[]): Promise<unknown> => {
      calls.push({ method: name, input: args[0] });
      return implementation === undefined ? sample : implementation(...args);
    };
    return fake as StylistAi[Method];
  };
  return {
    calls,
    analyzeGarments: method('analyzeGarments', SAMPLE.analysis),
    generateOutfits: method('generateOutfits', SAMPLE.outfits),
    checkOutfit: method('checkOutfit', SAMPLE.check),
    battleOutfits: method('battleOutfits', SAMPLE.battle),
    analyzeColor: method('analyzeColor', SAMPLE.color),
    adviseShop: method('adviseShop', SAMPLE.shop),
    chat: method('chat', SAMPLE.chat),
  };
}
