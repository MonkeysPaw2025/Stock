/**
 * Column maths for the wardrobe's two grids. Pure.
 *
 * Both grids are virtualised lists with a fixed number of columns, and each cell is given an
 * explicit width: a list row lays its cells out side by side, so without one the last, partly
 * filled row would stretch its tiles.
 */

/** Space between tiles of the pieces grid, in points. */
export const PIECE_GAP = 10;
/** Space between cards of the outfits grid, in points. */
export const OUTFIT_GAP = 12;

/** A grid's shape for a given width. */
export interface GridMetrics {
  columns: number;
  /** Width of one cell, in whole points. */
  cellWidth: number;
  gap: number;
}

/** Narrowest tile that still shows a garment and two words of its name. */
const MIN_PIECE_CELL = 96;

/**
 * Columns of the pieces grid: three on a phone, four once the column is as wide as the content
 * ever gets (tablets and wide web), two on a very narrow window.
 */
export function pieceColumns(width: number): number {
  if (width >= 500) return 4;
  if (width >= MIN_PIECE_CELL * 3 + PIECE_GAP * 2) return 3;
  return 2;
}

function metrics(width: number, columns: number, gap: number): GridMetrics {
  const usable = Math.max(0, Math.floor(width) - gap * (columns - 1));
  return { columns, cellWidth: Math.max(0, Math.floor(usable / columns)), gap };
}

/** The pieces grid for a content width (the list's width without its side padding). */
export function pieceGrid(width: number): GridMetrics {
  return metrics(width, pieceColumns(width), PIECE_GAP);
}

/** The outfits grid: two cards across on every width, one on a window too narrow for two. */
export function outfitGrid(width: number): GridMetrics {
  return metrics(width, width >= 300 ? 2 : 1, OUTFIT_GAP);
}
