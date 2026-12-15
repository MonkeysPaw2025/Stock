/**
 * Fitting a short figure into a fixed width by shrinking its type. Pure.
 *
 * React Native's `adjustsFontSizeToFit` does this on iOS and Android but is ignored on the web,
 * where a figure that is too wide is cut off with an ellipsis: "128,400" becomes "128…", which
 * is a different number. The kit therefore works the size out itself from an estimate of the
 * text's width. The estimate errs on the wide side, so the text ends up slightly small rather
 * than clipped, whatever system font the platform uses.
 */

/** Advance width of one character in the heavy system sans, in em. Deliberately generous. */
function advance(character: string): number {
  if (/[0-9]/.test(character)) return 0.68;
  if (/[.,:;'’·\s]/.test(character)) return 0.36;
  if (/[%MWmw@]/.test(character)) return 1;
  if (/[A-Z€£$¥#&+]/.test(character)) return 0.78;
  return 0.66;
}

/** Estimated width of `text` set on one line at `fontSize`, in the same unit as the font size. */
export function estimateTextWidth(text: string, fontSize: number): number {
  let ems = 0;
  for (const character of text) ems += advance(character);
  return ems * fontSize;
}

/**
 * The largest font size, no bigger than `fontSize` and no smaller than `minFontSize`, at which
 * `text` is estimated to fit on one line `available` wide.
 *
 * Returns `fontSize` unchanged while the width is not known yet (zero or less), and
 * `minFontSize` when even that is too big: the caller should then let the text wrap rather than
 * truncate it.
 */
export function fitFontSize(text: string, available: number, fontSize: number, minFontSize: number): number {
  if (!(available > 0) || !(fontSize > 0)) return fontSize;
  const natural = estimateTextWidth(text, fontSize);
  if (natural <= available) return fontSize;
  const fitted = Math.floor(((fontSize * available) / natural) * 10) / 10;
  return Math.max(Math.min(minFontSize, fontSize), fitted);
}
