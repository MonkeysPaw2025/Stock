/**
 * Model-facing output schemas: what each task asks the model to return.
 *
 * These are deliberately looser than the wire contract in `src/shared/api.ts`. Structured outputs
 * accept only a subset of JSON Schema: no numeric bounds (`minimum`, `maximum`, `multipleOf`), no
 * string lengths or patterns, no array bounds beyond `minItems` 0 or 1, no recursion, and every
 * object needs `additionalProperties: false`. So the schemas here use only plain types, enums,
 * nullable values and arrays, with every property required, and state the limits in descriptions.
 * The real limits are then enforced in code (`normalize.ts`: clamp, round, trim, cap) and by the
 * strict shared schemas (`guard.ts`).
 *
 * Shapes also differ from the wire contract where that helps the model:
 * - bounding boxes are absolute pixels (models are poor at normalised coordinates);
 * - `category` is not asked for, it follows from `subcategory`;
 * - photo routes carry a `photoUsable` flag so the model can say "nothing to assess" instead of
 *   inventing a result.
 *
 * The zod schemas exist to generate the JSON Schema sent to the API (through the SDK's own helper,
 * which knows the supported subset). Model replies are read with the tolerant normalisers, not
 * parsed with these schemas.
 */
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { BetaJSONOutputFormat } from '@anthropic-ai/sdk/resources/beta/messages';
import { z } from 'zod';

import { CHECK_CATEGORY_KEYS, MAX_DETECTED_GARMENTS } from '../../src/shared/api';
import { COLOR_SEASONS, FITS, MATERIALS, PATTERNS, SEASONS, SUBCATEGORIES } from '../../src/shared/taxonomy';

/** The AI tasks, one per AI route. */
export const AI_TASKS = [
  'analyzeGarments',
  'generateOutfits',
  'checkOutfit',
  'battleOutfits',
  'analyzeColor',
  'adviseShop',
  'chat',
] as const;
/** Name of an AI task. */
export type AiTask = (typeof AI_TASKS)[number];

const score = (what: string) => z.number().describe(`${what}, a whole number from 0 to 100`);
const level = (what: string) => z.number().describe(`${what}, a whole number from 1 to 5`);

const ColorSchema = z.object({
  hex: z.string().describe('Hex value as #RRGGBB'),
  name: z.string().describe('Plain colour name, one to three words, for example "Navy"'),
});

const AttributeFields = {
  name: z.string().describe('Short label as its owner would write it, at most six words'),
  subcategory: z.enum(SUBCATEGORIES),
  colors: z.array(ColorSchema).describe('One to three colours, dominant first'),
  pattern: z.enum(PATTERNS),
  material: z.enum(MATERIALS),
  formality: level('Formality'),
  warmth: level('Warmth'),
  seasons: z.array(z.enum(SEASONS)).describe('Every season it is realistically worn in, at least one'),
  waterproof: z.boolean(),
  fit: z.enum(FITS),
};

const PixelBoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
});

const AnalyzeGarmentsModelSchema = z.object({
  garments: z
    .array(
      z.object({
        ...AttributeFields,
        box: PixelBoxSchema.nullable().describe(
          'Bounding box in pixels of the image as given, origin top-left; null when the item fills the frame or its extent is unclear',
        ),
        confidence: z.number().describe('From 0 to 1'),
      }),
    )
    .describe(`At most ${MAX_DETECTED_GARMENTS} items, clearest first; empty when no clothing is visible`),
  note: z.string().nullable().describe('One short sentence when nothing usable was found, otherwise null'),
});

const OutfitModelSchema = z.object({
  name: z.string().describe('Two to four words'),
  itemIds: z.array(z.string()).describe('Wardrobe ids, two to eight, no repeats, accessories last'),
  rationale: z.string().describe('One or two sentences, at most 300 characters'),
});

const GenerateOutfitsModelSchema = z.object({
  outfits: z.array(OutfitModelSchema),
});

const CheckOutfitModelSchema = z.object({
  photoUsable: z.boolean().describe('False only when no outfit can be seen at all'),
  score: score('Overall score'),
  verdict: z.enum(['yes', 'almost', 'no']),
  headline: z.string().describe('At most 80 characters'),
  categories: z
    .array(
      z.object({
        key: z.enum(CHECK_CATEGORY_KEYS),
        score: score('Score'),
        comment: z.string().describe('One sentence, at most 200 characters'),
      }),
    )
    .describe('One entry for each key'),
  strengths: z.array(z.string()).describe('Up to three, each at most 140 characters'),
  suggestions: z
    .array(z.string())
    .describe('Up to three concrete changes, most impactful first, each at most 180 characters'),
});

const BattleOutfitsModelSchema = z.object({
  photosUsable: z.boolean().describe('False only when one of the photos shows no outfit at all'),
  winner: z.enum(['a', 'b', 'tie']),
  scoreA: score('Score of outfit A'),
  scoreB: score('Score of outfit B'),
  headline: z.string().describe('At most 80 characters'),
  commentA: z.string().describe('One or two sentences, at most 240 characters'),
  commentB: z.string().describe('One or two sentences, at most 240 characters'),
  deciding: z.string().describe('The one thing that decided it, at most 160 characters'),
});

const AnalyzeColorModelSchema = z.object({
  photoUsable: z
    .boolean()
    .describe('False only when no face is visible or the colours cannot be judged at all'),
  season: z.enum(COLOR_SEASONS),
  undertone: z.enum(['cool', 'neutral', 'warm']),
  depth: z.enum(['light', 'medium', 'deep']),
  chroma: z.enum(['soft', 'clear']),
  palette: z.array(ColorSchema).describe('Eight to twelve clothing colours that suit this colouring'),
  avoid: z.array(ColorSchema).describe('Up to six clothing colours to keep away from the face'),
  summary: z.string().describe('Two or three sentences, at most 400 characters'),
});

const AdviseShopModelSchema = z.object({
  photoUsable: z.boolean().describe('False only when no clothing item can be seen at all'),
  candidate: z.object(AttributeFields),
  verdict: z.enum(['buy', 'consider', 'skip']),
  headline: z.string().describe('At most 80 characters'),
  reasons: z.array(z.string()).describe('Two to four reasons, each at most 160 characters'),
  pairsWithIds: z.array(z.string()).describe('Up to eight wardrobe ids it pairs well with'),
  duplicateIds: z.array(z.string()).describe('Up to four wardrobe ids it would largely duplicate'),
});

const ChatModelSchema = z.object({
  reply: z.string().describe('The message shown to the user, plain text'),
  outfits: z
    .array(OutfitModelSchema)
    .describe('Outfits to show as cards, at most four; empty when none is proposed'),
});

const MODEL_SCHEMAS: Record<AiTask, z.ZodType> = {
  analyzeGarments: AnalyzeGarmentsModelSchema,
  generateOutfits: GenerateOutfitsModelSchema,
  checkOutfit: CheckOutfitModelSchema,
  battleOutfits: BattleOutfitsModelSchema,
  analyzeColor: AnalyzeColorModelSchema,
  adviseShop: AdviseShopModelSchema,
  chat: ChatModelSchema,
};

function toFormat(schema: z.ZodType): BetaJSONOutputFormat {
  // Keep only the wire fields. The helper also returns a `parse` function that throws on a reply
  // that does not match; replies are checked for `stop_reason` first and then read tolerantly.
  const { type, schema: jsonSchema } = betaZodOutputFormat(schema);
  return { type, schema: jsonSchema };
}

/** `output_config.format` for each task. Built once; identical bytes on every request, which keeps provider-side schema caches warm. */
export const OUTPUT_FORMATS: Readonly<Record<AiTask, BetaJSONOutputFormat>> = Object.fromEntries(
  AI_TASKS.map((task) => [task, toFormat(MODEL_SCHEMAS[task])]),
) as Record<AiTask, BetaJSONOutputFormat>;
