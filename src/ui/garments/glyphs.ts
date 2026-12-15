/**
 * Garment glyph geometry: one original flat-lay silhouette per group of subcategories. Pure data.
 *
 * Every glyph is drawn in a 100 by 100 box. `GarmentGlyph` renders the pieces in this order:
 * `body` (garment colour, outlined), the pattern overlay clipped to the body, `trim` (secondary
 * tint, outlined), `lines` (stroked details) and `dots` (buttons and the like).
 *
 * Paths use absolute M, L, Q, A and Z commands only. Closed shapes are filled with the even-odd
 * rule, so a subpath drawn inside another one is a hole (the buckle, the scarf loop). Subpaths of
 * one `body` must therefore touch at most along an edge, never overlap.
 */
import type { Subcategory } from '@/shared/taxonomy';

/** Edge length of the square every glyph is designed in. */
export const GLYPH_BOX = 100;

export const GLYPH_KINDS = [
  // tops
  'tee',
  'polo',
  'longsleeve',
  'shirt',
  'tank',
  'turtleneck',
  'sweater',
  'cardigan',
  'hoodie',
  // bottoms
  'trousers',
  'joggers',
  'leggings',
  'shorts',
  'skirt',
  // one-pieces
  'dress',
  'jumpsuit',
  // outerwear
  'blazer',
  'jacket',
  'overshirt',
  'vest',
  'coat',
  'parka',
  'raincoat',
  // shoes
  'sneaker',
  'boot',
  'loafer',
  'oxford',
  'sandal',
  'heel',
  'flat',
  // accessories
  'bag',
  'belt',
  'cap',
  'beanie',
  'scarf',
  'glove',
  'watch',
  'necklace',
  'sunglasses',
  'tie',
] as const;

/** A distinct silhouette. Several subcategories can share one. */
export type GlyphKind = (typeof GLYPH_KINDS)[number];

/** A small filled circle: `[centreX, centreY, radius]` in glyph units. */
export type GlyphDot = readonly [x: number, y: number, radius: number];

/** The drawing instructions for one glyph. */
export interface GlyphSpec {
  /** Closed silhouette, filled with the garment colour. Also the clip for pattern overlays. */
  body: string;
  /** Closed secondary shapes drawn over the body in the trim tint: soles, buckles, a watch case. */
  trim?: string;
  /** Open detail strokes: collars, plackets, seams, laces. */
  lines?: string;
  /** Buttons, eyelets and holes. */
  dots?: readonly GlyphDot[];
}

// Shared pieces of the long-sleeved torso: everything after the neckline, clockwise from the
// right shoulder, and the closing run back up the left shoulder.
const SLEEVES = 'L75 17 Q84 21 86 33 L94 76 L83 80 L71 41';
const LEFT_SIDE = 'L29 41 L17 80 L6 76 L14 33 Q16 21 25 17 Z';
const SOFT_HEM = 'L71 88 Q50 90.5 29 88';
const STRAIGHT_HEM = 'L71 88 L29 88';
const CUFFS = 'M93 71 L82 75 M7 71 L18 75';
const HEM_RIB = 'M29 83 Q50 85.5 71 83';
const CREW_RIB = 'M36.5 13 Q50 25.5 63.5 13';

const TEE_SLEEVES = 'L76 17 L94 33 L83 45 L71 37';
const TEE_LEFT = 'L29 37 L17 45 L6 33 L24 17 Z';

// Hooded bodies share the hood and shoulders; the hem differs.
const HOOD = 'M37 16 Q35 2 50 2 Q65 2 63 16';
const HOOD_OPENING = 'M37 16 Q50 29 63 16';

// Low shoes share one upper; the trims and stitching tell them apart.
const LOW_UPPER = 'M10 62 L10 54 Q10 49 15 49 L30 49 Q35 49 39 52 L48 58 Q58 63 74 63 Q91 64 92 71 L92 72 L10 72 Z';
const LOW_SOLE = 'M9 72 L93 72 L93 75 Q93 76 92 76 L30 76 L30 80 L9 80 Z';

export const GLYPHS: Record<GlyphKind, GlyphSpec> = {
  tee: {
    body: `M39 12 Q50 21 61 12 ${TEE_SLEEVES} ${SOFT_HEM} ${TEE_LEFT}`,
    lines: CREW_RIB,
  },
  polo: {
    body: `M39 12 L50 19 L61 12 ${TEE_SLEEVES} ${SOFT_HEM} ${TEE_LEFT}`,
    lines: 'M39 12 L44 26 L50 19 L56 26 L61 12 M50 19 L50 37',
  },
  longsleeve: {
    body: `M39 12 Q50 21 61 12 ${SLEEVES} ${SOFT_HEM} ${LEFT_SIDE}`,
    lines: CREW_RIB,
  },
  shirt: {
    body: `M39 11 L50 17 L61 11 ${SLEEVES} L71 86 Q60 92 50 88 Q40 92 29 86 ${LEFT_SIDE}`,
    lines: `M39 11 L43.5 24.5 L50 17 L56.5 24.5 L61 11 M50 17 L50 88 ${CUFFS}`,
    dots: [
      [50, 32, 1.5],
      [50, 46, 1.5],
      [50, 60, 1.5],
      [50, 74, 1.5],
    ],
  },
  tank: {
    body: 'M36 10 L43 10 Q50 25 57 10 L64 10 Q64 30 73 38 L73 88 Q50 90.5 27 88 L27 38 Q36 30 36 10 Z',
  },
  turtleneck: {
    body: `M40 4 L60 4 L62 13 ${SLEEVES} ${SOFT_HEM} L29 41 L17 80 L6 76 L14 33 Q16 21 25 17 L38 13 Z`,
    lines: `M38 13 Q50 18.5 62 13 M39.2 8.5 L60.8 8.5 ${CUFFS} ${HEM_RIB}`,
  },
  sweater: {
    body: `M39 12 Q50 21 61 12 ${SLEEVES} ${SOFT_HEM} ${LEFT_SIDE}`,
    lines: `${CREW_RIB} ${CUFFS} ${HEM_RIB}`,
  },
  cardigan: {
    body: `M39 12 L50 40 L61 12 ${SLEEVES} ${STRAIGHT_HEM} ${LEFT_SIDE}`,
    lines: `M50 40 L50 88 ${CUFFS} M29 83 L71 83`,
    dots: [
      [53.5, 50, 1.6],
      [53.5, 62, 1.6],
      [53.5, 74, 1.6],
    ],
  },
  hoodie: {
    body: `${HOOD} L75 18 Q84 22 86 33 L94 76 L83 80 L71 41 ${SOFT_HEM} L29 41 L17 80 L6 76 L14 33 Q16 22 25 18 Z`,
    lines: `${HOOD_OPENING} M46 24 L45.5 37 M54 24 L54.5 37 M38 64 L62 64 L67 80 L33 80 Z ${CUFFS}`,
  },

  trousers: {
    body: 'M29 10 L71 10 L77 90 L56 90 L50 40 L44 90 L23 90 Z',
    lines: 'M28.5 17 L71.5 17 M50 17 L50 34 M34 17 Q34 27 27.4 30 M66 17 Q66 27 72.6 30',
  },
  joggers: {
    body: 'M30 10 L70 10 L76 58 L71 82 L72 90 L57 90 L58 82 L50 40 L42 82 L43 90 L28 90 L29 82 L24 58 Z',
    lines: 'M29.5 17 L70.5 17 M47 17 L45.5 29 M53 17 L54.5 29 M29 82 L42 82 M58 82 L71 82',
  },
  leggings: {
    body: 'M34 10 L66 10 L70 42 L63 90 L55 90 L50 38 L45 90 L37 90 L30 42 Z',
    lines: 'M33.4 16 L66.6 16',
  },
  shorts: {
    body: 'M28 24 L72 24 L81 74 L55 74 L50 52 L45 74 L19 74 Z',
    lines: 'M26.8 31 L73.2 31 M50 31 L50 46 M34 31 Q34 40 25.4 43 M66 31 Q66 40 74.6 43',
  },
  skirt: {
    body: 'M34 16 L66 16 L85 80 Q50 90 15 80 Z',
    lines: 'M32 23 L68 23 M43 23 L38 85.5 M57 23 L62 85.5',
  },

  dress: {
    body: 'M38 8 L44 8 Q50 18 56 8 L62 8 L67 24 L62 42 L82 86 Q50 96 18 86 L38 42 L33 24 Z',
    lines: 'M38 42 Q50 45.5 62 42',
  },
  jumpsuit: {
    body: 'M38 6 L44 6 Q50 14 56 6 L62 6 L66 20 L64 42 L71 92 L55 92 L50 54 L45 92 L29 92 L36 42 L34 20 Z',
    lines: 'M36 42 L64 42 M50 10 L50 42',
  },

  blazer: {
    body: `M40 10 L50 30 L60 10 L75 16 Q84 20 86 32 L94 76 L83 80 L71 41 L71 90 L29 90 L29 41 L17 80 L6 76 L14 32 Q16 20 25 16 Z`,
    lines: 'M40 10 L34 30 L50 52 M60 10 L66 30 L50 52 M50 52 L50 90 M33 71 L43 71 M57 71 L67 71',
    dots: [
      [53.5, 61, 1.6],
      [53.5, 71, 1.6],
    ],
  },
  jacket: {
    body: `M38 8 L62 8 L64 14 ${SLEEVES} ${STRAIGHT_HEM} L29 41 L17 80 L6 76 L14 33 Q16 21 25 17 L36 14 Z`,
    lines: `M36 14 Q50 20.5 64 14 M50 17.5 L50 88 M29 82 L71 82 M35 60 L43 70 M65 60 L57 70 ${CUFFS}`,
  },
  overshirt: {
    body: `M39 11 L50 17 L61 11 ${SLEEVES} ${STRAIGHT_HEM} ${LEFT_SIDE}`,
    lines: `M39 11 L43.5 24.5 L50 17 L56.5 24.5 L61 11 M50 17 L50 88 M34 36 L45 36 L45 48 L34 48 Z M55 36 L66 36 L66 48 L55 48 Z ${CUFFS}`,
  },
  vest: {
    body: 'M38 9 L62 9 L72 15 Q69 32 75 42 L75 88 L25 88 L25 42 Q31 32 28 15 Z',
    lines: 'M38 9 Q50 17.5 62 9 M50 13.5 L50 88 M25 57 L75 57 M25 72 L75 72',
  },
  coat: {
    body: 'M40 6 L50 24 L60 6 L74 11 Q83 15 85 27 L92 70 L81 74 L72 37 L75 94 L25 94 L28 37 L19 74 L8 70 L15 27 Q17 15 26 11 Z',
    lines: 'M40 6 L33.5 24 L50 44 M60 6 L66.5 24 L50 44 M50 44 L50 94 M32 68.5 L42 66.5 M68 68.5 L58 66.5',
    dots: [
      [54, 53, 1.6],
      [54, 65, 1.6],
      [54, 77, 1.6],
    ],
  },
  parka: {
    body: `${HOOD} L75 18 Q84 22 86 33 L93 74 L82 78 L72 42 L73 94 L27 94 L28 42 L18 78 L7 74 L14 33 Q16 22 25 18 Z`,
    lines: `${HOOD_OPENING} M50 22.5 L50 94 M28 51 L72 51 M27.6 65 L72.4 65 M27.3 79 L72.7 79`,
  },
  raincoat: {
    body: `${HOOD} L75 18 Q84 22 86 33 L93 74 L82 78 L72 42 L73 94 L27 94 L28 42 L18 78 L7 74 L14 33 Q16 22 25 18 Z`,
    lines: `${HOOD_OPENING} M50 22.5 L50 94 M33 68 L44 68 M56 68 L67 68`,
    dots: [
      [53.5, 36, 1.5],
      [53.5, 50, 1.5],
      [53.5, 82, 1.5],
    ],
  },

  sneaker: {
    body: 'M12 44 Q12 37 19 37 L31 37 Q35 37 38 40 L55 53 Q60 57 70 58 Q89 59 92 68 L92 70 L10 70 L10 52 Q10 46 12 44 Z',
    trim: 'M8 70 L93 70 Q94 70 94 72 Q94 79 86 79 L14 79 Q8 79 8 73 Z',
    lines: 'M41.5 50 L47 45 M47 54 L52.5 49 M52.5 57.5 L58 53 M77 59.5 Q80.5 64 79.5 70 M21 37 L19.5 70',
  },
  boot: {
    body: 'M28 18 Q28 15 31 15 L51 15 Q54 15 54 18 L54 46 Q56 53 68 56 Q87 59 89 70 L89 74 L28 74 Z',
    trim: 'M26 74 L91 74 L91 78 Q91 80 89 80 L46 80 L44 78 L44 85 L26 85 Z',
    lines: 'M38 15.5 L36.5 42 Q41 45.5 45.5 42 L44 15.5',
  },
  loafer: {
    body: LOW_UPPER,
    trim: LOW_SOLE,
    lines: 'M39 52 Q46 64.5 68 63.5 M48 58.5 L53.5 65.5',
  },
  oxford: {
    body: LOW_UPPER,
    trim: LOW_SOLE,
    lines: 'M42 54.5 L46 50.5 M47 57.5 L51 53.5 M52 60 L56 56.5 M75 63.2 Q78 67 77 72',
  },
  sandal: {
    body: 'M57 64 Q59 47 70 47 Q81 47 83 64 L77 64 Q76 53 70 53 Q64 53 63 64 Z M14 64 L22 37 L29 37 L45 64 L38 64 L27.5 46 L21 64 Z',
    trim: 'M8 68.5 Q8 64 12 64 L88 64 Q93 64 93 68.5 Q93 73 88 73 L12 73 Q8 73 8 68.5 Z',
  },
  heel: {
    body: 'M14 38 Q20 35 24 42 Q34 58 56 62 Q78 64 90 68 Q94 70 93 74 L60 74 Q42 73 32 62 L30 62 L27 86 L21 86 L16 56 Q12 46 14 38 Z',
  },
  flat: {
    body: 'M10 64 Q9 56 16 57 Q22 58 26 62 Q40 70 58 66 Q74 62 86 64 Q93 66 93 71 L93 72 L10 72 Z',
    trim: 'M9 72 L94 72 Q94 76 90 76 L13 76 Q9 76 9 72 Z',
  },

  bag: {
    body: 'M22 40 L78 40 L85 84 Q86 90 80 90 L20 90 Q14 90 15 84 Z M33 40 Q33 12 50 12 Q67 12 67 40 L61 40 Q61 18 50 18 Q39 18 39 40 Z',
    lines: 'M20.9 47 L79.1 47',
  },
  belt: {
    body: 'M10 44 L74 44 L74 58 L10 58 L3 51 Z',
    trim: 'M70 37 L95 37 L95 65 L70 65 Z M76 43 L76 59 L89 59 L89 43 Z',
    lines: 'M76 51 L92 51',
    dots: [
      [18, 51, 1.6],
      [27, 51, 1.6],
      [36, 51, 1.6],
    ],
  },
  cap: {
    body: 'M16 64 Q14 28 46 27 Q72 27 78 54 Q96 57 97 65 Q97 69 92 69 L20 69 Q16 69 16 64 Z',
    lines: 'M16.4 60 Q50 55 78 54 M46 27 Q58 40 60 55.6',
    dots: [[46, 26.5, 1.8]],
  },
  beanie: {
    body: 'M24 62 Q22 20 50 20 Q78 20 76 62 Z M19 62 L81 62 Q83 62 83 64 L83 78 Q83 80 81 80 L19 80 Q17 80 17 78 L17 64 Q17 62 19 62 Z',
    lines: 'M28 65.5 L28 76.5 M39 65.5 L39 76.5 M50 65.5 L50 76.5 M61 65.5 L61 76.5 M72 65.5 L72 76.5',
  },
  scarf: {
    body: 'M30 18 Q50 8 70 18 Q80 24 74 34 Q64 44 50 44 Q36 44 26 34 Q20 24 30 18 Z M35 23 Q50 17 65 23 Q69 26 65 30 Q58 36 50 36 Q42 36 35 30 Q31 26 35 23 Z M37 45 L31 86 L45 88 L49 47 Z M52 47 L58 83 L71 80 L62 44 Z',
    lines: 'M33.5 87 L33 92 M38 87.6 L37.5 92.6 M42.5 88.2 L42 93.2 M60.5 83 L61.5 88 M65 82 L66 87 M69 81 L70 86',
  },
  glove: {
    body: 'M33 90 L33 62 L25 44 Q23 38 27.5 36.5 Q32 35 34.5 40 L39 50 L39 24 Q39 18 44 18 Q49 18 49 24 L49 20 Q49 14 54 14 Q59 14 59 20 L59 23 Q59 17 64 17 Q69 17 69 23 L69 31 Q69 26 73.5 26 Q78 26 78 31 L78 60 Q78 70 72 76 L72 90 Z',
    lines: 'M49 24 L49 46 M59 23 L59 46 M69 31 L69 48 M33 80 L72 80',
  },
  watch: {
    body: 'M41 6 L59 6 L62 34 L38 34 Z M38 66 L62 66 L59 94 L41 94 Z',
    trim: 'M27 50 A23 23 0 1 0 73 50 A23 23 0 1 0 27 50 Z M73.5 47 L77.5 47 L77.5 53 L73.5 53 Z',
    lines: 'M33.5 50 A16.5 16.5 0 1 0 66.5 50 A16.5 16.5 0 1 0 33.5 50 M50 50 L50 38.5 M50 50 L58 54.5',
  },
  necklace: {
    body: 'M20 14 Q20 64 50 68 Q80 64 80 14 L76 14 Q76 60 50 64 Q24 60 24 14 Z',
    trim: 'M50 65 L58 76 L50 89 L42 76 Z',
  },
  sunglasses: {
    body: 'M8 42 Q8 37 13 37 L40 37 Q45 37 45 42 L44 53 Q43 65 31 65 L23 65 Q10 65 9 53 Z M55 42 Q55 37 60 37 L87 37 Q92 37 92 42 L91 53 Q90 65 77 65 L69 65 Q57 65 56 53 Z',
    lines: 'M45 43 Q50 39 55 43 M8 41 L3 39 M92 41 L97 39',
  },
  tie: {
    body: 'M42 8 L58 8 L55.5 21 L44.5 21 Z M44.5 21 L55.5 21 L63 74 L50 92 L37 74 Z',
  },
};

/** Which silhouette each subcategory is drawn with. */
export const GLYPH_FOR_SUBCATEGORY: Record<Subcategory, GlyphKind> = {
  tshirt: 'tee',
  longsleeve: 'longsleeve',
  polo: 'polo',
  shirt: 'shirt',
  blouse: 'shirt',
  tank: 'tank',
  turtleneck: 'turtleneck',
  sweater: 'sweater',
  cardigan: 'cardigan',
  hoodie: 'hoodie',
  sweatshirt: 'sweater',

  jeans: 'trousers',
  trousers: 'trousers',
  chinos: 'trousers',
  shorts: 'shorts',
  skirt: 'skirt',
  leggings: 'leggings',
  joggers: 'joggers',

  dress: 'dress',
  jumpsuit: 'jumpsuit',

  blazer: 'blazer',
  jacket: 'jacket',
  overshirt: 'overshirt',
  vest: 'vest',
  coat: 'coat',
  parka: 'parka',
  raincoat: 'raincoat',

  sneakers: 'sneaker',
  boots: 'boot',
  loafers: 'loafer',
  dress_shoes: 'oxford',
  sandals: 'sandal',
  heels: 'heel',
  flats: 'flat',

  bag: 'bag',
  belt: 'belt',
  hat: 'cap',
  beanie: 'beanie',
  scarf: 'scarf',
  gloves: 'glove',
  watch: 'watch',
  jewelry: 'necklace',
  sunglasses: 'sunglasses',
  tie: 'tie',
};

/** The drawing for a subcategory. */
export function glyphFor(subcategory: Subcategory): GlyphSpec {
  return GLYPHS[GLYPH_FOR_SUBCATEGORY[subcategory]];
}
