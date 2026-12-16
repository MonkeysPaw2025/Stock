/**
 * What travels with a set of pieces to the builder besides the pieces themselves. The pieces go
 * in the route (`routes.outfitBuilder({ items })`), so the link works on its own and survives a
 * reload. The name, the occasion and where the outfit came from do not fit a link: the screen
 * that opens the builder leaves them here, and the builder picks them up when it mounts.
 *
 * Kept in memory only. After a reload the builder opens with the pieces from the link, names
 * the outfit itself and treats it as made by hand.
 */
import type { OutfitSource } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

/** What the builder starts from when it is opened for an unsaved outfit. */
export interface BuilderDraft {
  itemIds: readonly string[];
  name: string;
  occasion: Occasion | null;
  /** Where the pieces came from. Kept when the outfit is saved without changing them. */
  source: OutfitSource;
  rationale: string | null;
}

let pending: BuilderDraft | null = null;

/** Leaves a draft for the builder that is about to open. `null` clears it. */
export function setBuilderDraft(draft: BuilderDraft | null): void {
  pending = draft;
}

/**
 * The waiting draft, without forgetting it: a component may read it more than once while it
 * mounts. Call {@link clearBuilderDraft} once the builder is on screen.
 */
export function peekBuilderDraft(): BuilderDraft | null {
  return pending;
}

/** Forgets the draft, so the next plain visit to the builder starts empty. */
export function clearBuilderDraft(): void {
  pending = null;
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * What the builder starts a new outfit from: the pieces named in the link, with the details
 * left by the screen that opened it when they are about the same pieces. A link without pieces
 * (or a reload that lost the details) still works: `null` for no pieces, otherwise the pieces
 * alone.
 */
export function resolveBuilderDraft(
  items: readonly string[],
  handedOver: BuilderDraft | null,
): BuilderDraft | null {
  if (items.length === 0) return null;
  if (handedOver !== null && sameSet(handedOver.itemIds, items)) return handedOver;
  return { itemIds: items, name: '', occasion: null, source: 'manual', rationale: null };
}
