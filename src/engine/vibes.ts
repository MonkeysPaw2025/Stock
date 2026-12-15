/**
 * Style vibes as garment signals: which kinds of piece, materials, patterns, fits and colours
 * read as each vibe. Used for the profile-fit part of cohesion. Internal to the engine.
 */
import type { Fit, Material, Pattern, Subcategory, Vibe } from '@/shared/taxonomy';

import type { PieceBase } from './pieces';

interface VibeRule {
  subcategories: readonly Subcategory[];
  materials: readonly Material[];
  patterns: readonly Pattern[];
  fits: readonly Fit[];
  /** Optional colour test. When absent, colour says nothing about the vibe. */
  color: ((piece: PieceBase) => boolean) | null;
}

const isPastel = (piece: PieceBase): boolean =>
  piece.lightness >= 68 && piece.chroma >= 8 && piece.chroma <= 45;
const isEarthy = (piece: PieceBase): boolean =>
  (piece.hue >= 15 && piece.hue <= 70 && piece.chroma >= 10 && piece.chroma <= 60) ||
  (piece.hue > 70 && piece.hue <= 160 && piece.chroma <= 40 && !piece.neutral);

const VIBE_RULES: Record<Vibe, VibeRule> = {
  minimal: {
    subcategories: [
      'tshirt',
      'longsleeve',
      'turtleneck',
      'shirt',
      'sweater',
      'trousers',
      'jeans',
      'coat',
      'sneakers',
      'loafers',
      'flats',
      'watch',
    ],
    materials: [],
    patterns: ['solid', 'textured'],
    fits: [],
    color: (piece) => piece.neutral,
  },
  classic: {
    subcategories: [
      'shirt',
      'polo',
      'sweater',
      'cardigan',
      'turtleneck',
      'trousers',
      'chinos',
      'jeans',
      'skirt',
      'dress',
      'blazer',
      'coat',
      'loafers',
      'dress_shoes',
      'boots',
      'heels',
      'flats',
      'belt',
      'watch',
      'scarf',
      'tie',
    ],
    materials: ['wool', 'cotton', 'leather', 'silk'],
    patterns: ['solid', 'striped', 'checked'],
    fits: ['slim', 'regular'],
    color: null,
  },
  streetwear: {
    subcategories: [
      'tshirt',
      'hoodie',
      'sweatshirt',
      'joggers',
      'jeans',
      'shorts',
      'sneakers',
      'parka',
      'jacket',
      'hat',
      'beanie',
      'bag',
    ],
    materials: ['denim', 'synthetic'],
    patterns: ['graphic'],
    fits: ['relaxed', 'oversized'],
    color: null,
  },
  sporty: {
    subcategories: [
      'tshirt',
      'tank',
      'hoodie',
      'sweatshirt',
      'joggers',
      'leggings',
      'shorts',
      'sneakers',
      'hat',
      'parka',
    ],
    materials: ['synthetic'],
    patterns: ['solid', 'graphic'],
    fits: [],
    color: null,
  },
  preppy: {
    subcategories: [
      'polo',
      'shirt',
      'sweater',
      'cardigan',
      'chinos',
      'shorts',
      'skirt',
      'blazer',
      'vest',
      'loafers',
      'belt',
    ],
    materials: ['cotton', 'wool', 'knit'],
    patterns: ['striped', 'checked'],
    fits: ['slim', 'regular'],
    color: null,
  },
  workwear: {
    subcategories: [
      'overshirt',
      'jacket',
      'vest',
      'jeans',
      'chinos',
      'trousers',
      'boots',
      'beanie',
      'tshirt',
      'longsleeve',
      'shirt',
    ],
    materials: ['denim', 'canvas', 'leather', 'wool'],
    patterns: ['solid', 'checked'],
    fits: ['regular', 'relaxed'],
    color: isEarthy,
  },
  edgy: {
    subcategories: [
      'jacket',
      'boots',
      'jeans',
      'tshirt',
      'tank',
      'turtleneck',
      'heels',
      'jewelry',
      'sunglasses',
    ],
    materials: ['leather'],
    patterns: ['graphic'],
    fits: ['slim', 'oversized'],
    color: (piece) => piece.lightness < 22,
  },
  bohemian: {
    subcategories: [
      'blouse',
      'dress',
      'skirt',
      'cardigan',
      'vest',
      'sandals',
      'boots',
      'hat',
      'scarf',
      'jewelry',
      'bag',
    ],
    materials: ['linen', 'suede', 'knit', 'silk'],
    patterns: ['floral', 'dotted', 'other'],
    fits: ['relaxed', 'oversized'],
    color: isEarthy,
  },
  romantic: {
    subcategories: ['blouse', 'dress', 'skirt', 'cardigan', 'heels', 'flats', 'jewelry', 'scarf'],
    materials: ['silk', 'knit'],
    patterns: ['floral', 'dotted'],
    fits: [],
    color: (piece) => isPastel(piece) || ((piece.hue >= 320 || piece.hue <= 15) && piece.chroma > 20),
  },
};

/**
 * How strongly one piece reads as a vibe, 0 to 1. The kind of garment carries most of the
 * signal; material, pattern, fit and (where the vibe has an opinion) colour refine it.
 */
export function vibeAffinity(piece: PieceBase, vibe: Vibe): number {
  const rule = VIBE_RULES[vibe];
  const { garment } = piece;
  const kind = rule.subcategories.includes(garment.subcategory) ? 1 : 0;
  const details =
    (rule.materials.includes(garment.material) ? 1 : 0) +
    (rule.patterns.includes(garment.pattern) ? 1 : 0) +
    (rule.fits.includes(garment.fit) ? 1 : 0);
  const detailScore = Math.min(1, details / 2);
  if (rule.color === null) return 0.6 * kind + 0.4 * detailScore;
  return 0.5 * kind + 0.25 * detailScore + 0.25 * (rule.color(piece) ? 1 : 0);
}

/** How well a set of pieces matches any of the given vibes, 0 to 1 (mean of each piece's best vibe). */
export function vibeFit(pieces: readonly PieceBase[], vibes: readonly Vibe[]): number {
  if (pieces.length === 0 || vibes.length === 0) return 0;
  let sum = 0;
  for (const piece of pieces) {
    let best = 0;
    for (const vibe of vibes) best = Math.max(best, vibeAffinity(piece, vibe));
    sum += best;
  }
  return sum / pieces.length;
}

/** The vibe from `vibes` that a set of pieces matches best, or `null` when the list is empty. */
export function strongestVibe(pieces: readonly PieceBase[], vibes: readonly Vibe[]): Vibe | null {
  let best: Vibe | null = null;
  let bestScore = -1;
  for (const vibe of vibes) {
    const score = vibeFit(pieces, [vibe]);
    if (score > bestScore) {
      best = vibe;
      bestScore = score;
    }
  }
  return best;
}
