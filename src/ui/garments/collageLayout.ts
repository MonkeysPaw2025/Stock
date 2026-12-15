/**
 * Flat-lay layout for an outfit collage. Pure maths: subcategories in, squares out.
 *
 * The rules a stylist would follow when laying an outfit on a bed:
 * - outer layers and tops go in the upper area, bottoms beside or below them;
 * - shoes go at the bottom;
 * - accessories are small and sit at the side;
 * - nothing overlaps, and the pieces fill the space they are given.
 *
 * Several arrangements satisfy those rules (one, two or three pieces per row; small pieces in the
 * rows or in a rail down the right edge). The layout tries each and keeps the one that covers
 * the most area, with a small preference for tidy ones (no pair of shoes stranded on a row of
 * its own next to a rail), so the same function gives a balanced result for two pieces or eight,
 * in a thumbnail or a hero, square or not.
 */
import { SUBCATEGORY_INFO } from '@/shared/taxonomy';
import type { Subcategory } from '@/shared/taxonomy';

/** Where a piece belongs in the flat-lay. Listed in layout order. */
export const COLLAGE_ROLES = ['outer', 'top', 'full', 'bottom', 'shoes', 'accessory'] as const;
export type CollageRole = (typeof COLLAGE_ROLES)[number];

/** One garment's square in the collage, in the same units as the canvas size. */
export interface CollagePlacement {
  /** Index of the garment in the array given to {@link layoutCollage}. */
  index: number;
  role: CollageRole;
  /** Left edge. */
  x: number;
  /** Top edge. */
  y: number;
  /** Edge length of the square. */
  size: number;
}

/** Most pieces a collage shows. Extra pieces are left out, accessories first. */
export const MAX_COLLAGE_ITEMS = 8;

/** Relative edge length of each role. Shoes and accessories are drawn smaller than clothes. */
const ROLE_SCALE: Record<CollageRole, number> = {
  outer: 1,
  top: 1,
  full: 1,
  bottom: 1,
  shoes: 0.72,
  accessory: 0.56,
};

/** Padding around the collage and the gap between pieces, as fractions of the shorter edge. */
const PADDING_FRACTION = 0.05;
const GAP_FRACTION = 0.03;
/** A rail piece is never wider than this share of the inner width, nor than this share of a full-size piece. */
const RAIL_WIDTH_FRACTION = 0.28;
const RAIL_TO_UNIT = 0.8;
/** A later candidate replaces the best one only when it scores this much better. */
const IMPROVEMENT = 1.02;
/**
 * Share of its coverage a candidate gives up for each lone pair of shoes left on a row of its own
 * while a rail is there to take it. Two arrangements that cover about the same area then resolve
 * to the tidier one: a full grid of clothes with every small piece down the side.
 */
const STRANDED_SHOES_PENALTY = 0.06;
/** Rows of single pieces are nudged apart sideways by up to this share of a piece. */
const STAGGER = 0.3;
/** Spare height is shared between rows, up to this share of a piece per gap. */
const MAX_ROW_SPREAD = 0.25;

/** The collage role of a subcategory. */
export function collageRole(subcategory: Subcategory): CollageRole {
  const { category } = SUBCATEGORY_INFO[subcategory];
  switch (category) {
    case 'outerwear':
      return 'outer';
    case 'top':
      return 'top';
    case 'onepiece':
      return 'full';
    case 'bottom':
      return 'bottom';
    case 'shoes':
      return 'shoes';
    case 'accessory':
      return 'accessory';
  }
}

interface Piece {
  index: number;
  role: CollageRole;
  scale: number;
}

interface Candidate {
  rows: Piece[][];
  rail: Piece[];
}

const LAYER_ORDER = { outer: 0, mid: 1, base: 2, none: 3 } as const;

/** Pieces in layout order (outer layers first, accessories last), capped at the collage maximum. */
function orderedPieces(subcategories: readonly Subcategory[]): Piece[] {
  return subcategories
    .map((subcategory, index) => {
      const role = collageRole(subcategory);
      return { index, role, scale: ROLE_SCALE[role], layer: LAYER_ORDER[SUBCATEGORY_INFO[subcategory].layer] };
    })
    .sort(
      (a, b) =>
        COLLAGE_ROLES.indexOf(a.role) - COLLAGE_ROLES.indexOf(b.role) || a.layer - b.layer || a.index - b.index,
    )
    .slice(0, MAX_COLLAGE_ITEMS)
    .map(({ index, role, scale }) => ({ index, role, scale }));
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += size) rows.push(items.slice(start, start + size));
  return rows;
}

const RAIL_MODES = ['none', 'accessories', 'small'] as const;
const ROW_LENGTHS = [2, 3, 1] as const;

/** Every arrangement worth trying, most conventional first. */
function candidates(pieces: readonly Piece[]): Candidate[] {
  const upper = pieces.filter((piece) => piece.role === 'outer' || piece.role === 'top' || piece.role === 'full');
  const lower = pieces.filter((piece) => piece.role === 'bottom');
  const shoes = pieces.filter((piece) => piece.role === 'shoes');
  const accessories = pieces.filter((piece) => piece.role === 'accessory');
  const result: Candidate[] = [];

  for (const railMode of RAIL_MODES) {
    if (railMode !== 'none' && accessories.length === 0) continue;
    if (railMode === 'small' && shoes.length === 0) continue;
    const shoesInRail = railMode === 'small';
    const rail = railMode === 'none' ? [] : shoesInRail ? [...accessories, ...shoes] : accessories;
    const lowerFlow = shoesInRail ? lower : [...lower, ...shoes];
    if (rail.length > 0 && upper.length + lowerFlow.length === 0) continue;

    for (const rowLength of ROW_LENGTHS) {
      for (const breakAfterUpper of [true, false]) {
        const rows = breakAfterUpper
          ? [...chunk(upper, rowLength), ...chunk(lowerFlow, rowLength)]
          : chunk([...upper, ...lowerFlow], rowLength);
        if (railMode === 'none') {
          if (rows.length === 0) {
            rows.push(...chunk(accessories, rowLength));
          } else {
            // At the right-hand end of the rows, one per row from the top.
            accessories.forEach((piece, position) => rows[position % rows.length]?.push(piece));
          }
        }
        if (rows.length > 0) result.push({ rows, rail });
      }
    }
  }
  return result;
}

interface Solved {
  placements: CollagePlacement[];
  /** Covered area as a share of the canvas, less the penalties for untidy arrangements. */
  score: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const round = (value: number): number => Math.round(value * 100) / 100;

function solve(candidate: Candidate, width: number, height: number): Solved | null {
  const shorter = Math.min(width, height);
  const padding = shorter * PADDING_FRACTION;
  const gap = shorter * GAP_FRACTION;
  const innerWidth = width - 2 * padding;
  const innerHeight = height - 2 * padding;
  const { rows, rail } = candidate;

  const rowScales = rows.map((row) => sum(row.map((piece) => piece.scale)));
  const rowHeights = rows.map((row) => Math.max(...row.map((piece) => piece.scale)));
  const unitFor = (mainWidth: number): number =>
    Math.min(
      ...rows.map((row, position) => (mainWidth - gap * (row.length - 1)) / (rowScales[position] ?? 1)),
      (innerHeight - gap * (rows.length - 1)) / sum(rowHeights),
    );

  let railSize = 0;
  let mainWidth = innerWidth;
  if (rail.length > 0) {
    const widest = Math.min(innerWidth * RAIL_WIDTH_FRACTION, (innerHeight - gap * (rail.length - 1)) / rail.length);
    // Sized against the main pieces first, then the main area takes back whatever the rail gave up.
    railSize = Math.min(widest, unitFor(innerWidth - widest - gap) * RAIL_TO_UNIT);
    mainWidth = innerWidth - railSize - gap;
  }
  const unit = unitFor(mainWidth);
  if (!(unit > 0) || (rail.length > 0 && !(railSize > 0))) return null;

  // Rows: centred as a block, with spare height shared between them up to a limit.
  const blockHeight = unit * sum(rowHeights) + gap * (rows.length - 1);
  const spare = innerHeight - blockHeight;
  const spread = Math.min(spare / (rows.length + 1), unit * MAX_ROW_SPREAD);
  const blockTop = padding + (spare - spread * (rows.length - 1)) / 2;
  const allSingles = rail.length === 0 && rows.length > 1 && rows.every((row) => row.length === 1);

  const placements: CollagePlacement[] = [];
  let rowTop = blockTop;
  rows.forEach((row, position) => {
    const rowHeight = unit * (rowHeights[position] ?? 1);
    const rowWidth = unit * (rowScales[position] ?? 1) + gap * (row.length - 1);
    const slack = (mainWidth - rowWidth) / 2;
    const stagger = allSingles ? Math.min(slack, unit * STAGGER) * (position % 2 === 0 ? -1 : 1) : 0;
    let x = padding + slack + stagger;
    for (const piece of row) {
      const size = unit * piece.scale;
      // Shoes stand on the row's baseline; everything else is centred in it.
      const y = piece.role === 'shoes' ? rowTop + rowHeight - size : rowTop + (rowHeight - size) / 2;
      placements.push({ index: piece.index, role: piece.role, x, y, size });
      x += size + gap;
    }
    rowTop += rowHeight + gap + spread;
  });
  const blockBottom = rowTop - gap - spread;

  if (rail.length > 0) {
    // Right beside the rows. When the rows are narrower than their area (the pieces are limited
    // by height), the rail closes up to them, so rows and rail sit centred as one group instead
    // of leaving a hole in the middle.
    const widestRow = Math.max(
      ...rows.map((row, position) => unit * (rowScales[position] ?? 1) + gap * (row.length - 1)),
    );
    const x = padding + innerWidth - railSize - Math.max(0, (mainWidth - widestRow) / 2);
    const needed = railSize * rail.length + gap * (rail.length - 1);
    // Alongside the rows when it fits there, otherwise the full inner height.
    const fitsBlock = needed <= blockBottom - blockTop;
    const top = fitsBlock ? blockTop : padding;
    const bottom = fitsBlock ? blockBottom : padding + innerHeight;
    if (rail.length === 1) {
      const [piece] = rail;
      if (piece) {
        const firstRowHeight = unit * (rowHeights[0] ?? 1);
        const y = piece.role === 'shoes' ? bottom - railSize : top + Math.max(0, (firstRowHeight - railSize) / 2);
        placements.push({ index: piece.index, role: piece.role, x, y: Math.min(y, bottom - railSize), size: railSize });
      }
    } else {
      const step = (bottom - top - railSize) / (rail.length - 1);
      rail.forEach((piece, position) => {
        placements.push({ index: piece.index, role: piece.role, x, y: top + step * position, size: railSize });
      });
    }
  }

  const coverage = sum(placements.map((placement) => placement.size ** 2)) / (width * height);
  const stranded =
    rail.length > 0 ? rows.filter((row) => row.length === 1 && row[0]?.role === 'shoes').length : 0;
  return { placements, score: coverage * (1 - STRANDED_SHOES_PENALTY * stranded) };
}

/**
 * Lays an outfit out as a tidy flat-lay inside a `width` by `height` canvas.
 *
 * @param subcategories The outfit's pieces, in any order. At most {@link MAX_COLLAGE_ITEMS} are
 * placed; when there are more, accessories are dropped first.
 * @returns One square per placed piece, in paint order (outer layers first). Coordinates are
 * rounded to two decimals. Empty when there is nothing to place or the canvas has no area.
 */
export function layoutCollage(
  subcategories: readonly Subcategory[],
  width: number,
  height: number,
): CollagePlacement[] {
  if (!(width > 0) || !(height > 0)) return [];
  const pieces = orderedPieces(subcategories);
  if (pieces.length === 0) return [];

  let best: Solved | null = null;
  for (const candidate of candidates(pieces)) {
    const solved = solve(candidate, width, height);
    if (solved && (best === null || solved.score > best.score * IMPROVEMENT)) best = solved;
  }
  if (best === null) return [];

  const order = new Map(pieces.map((piece, position) => [piece.index, position]));
  return best.placements
    .map((placement) => ({
      ...placement,
      x: round(placement.x),
      y: round(placement.y),
      size: round(placement.size),
    }))
    .sort((a, b) => (order.get(a.index) ?? 0) - (order.get(b.index) ?? 0));
}
