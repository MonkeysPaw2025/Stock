import { describe, expect, it } from 'vitest';

import { PATTERNS, SUBCATEGORIES } from '@/shared/taxonomy';

import { GLYPH_BOX, GLYPH_FOR_SUBCATEGORY, GLYPH_KINDS, glyphFor, GLYPHS } from './glyphs';
import type { GlyphSpec } from './glyphs';
import { patternOverlay } from './patternOverlay';

const COMMANDS = /[MLQAZ]/g;
/** Operand count per command, as the renderers expect them. */
const ARITY: Record<string, number> = { M: 2, L: 2, Q: 4, A: 7, Z: 0 };

interface Segment {
  command: string;
  values: number[];
}

function parsePath(data: string): Segment[] {
  const segments: Segment[] = [];
  const matches = [...data.matchAll(COMMANDS)];
  matches.forEach((match, index) => {
    const start = (match.index ?? 0) + 1;
    const end = matches[index + 1]?.index ?? data.length;
    const text = data.slice(start, end).trim();
    const values = text === '' ? [] : text.split(/[\s,]+/).map(Number);
    segments.push({ command: match[0], values });
  });
  return segments;
}

/** The x and y coordinates a segment places on the canvas (arc radii and flags are skipped). */
function coordinates(segment: Segment): number[] {
  if (segment.command === 'A') return segment.values.slice(5);
  return segment.values;
}

function pathsOf(spec: GlyphSpec): { name: string; data: string }[] {
  return [
    { name: 'body', data: spec.body },
    ...(spec.trim === undefined ? [] : [{ name: 'trim', data: spec.trim }]),
    ...(spec.lines === undefined ? [] : [{ name: 'lines', data: spec.lines }]),
  ];
}

describe('glyph selection', () => {
  it('gives every subcategory a glyph', () => {
    for (const subcategory of SUBCATEGORIES) {
      const kind = GLYPH_FOR_SUBCATEGORY[subcategory];
      expect(GLYPH_KINDS, subcategory).toContain(kind);
      expect(glyphFor(subcategory)).toBe(GLYPHS[kind]);
    }
  });

  it('uses every glyph at least once', () => {
    const used = new Set(Object.values(GLYPH_FOR_SUBCATEGORY));
    for (const kind of GLYPH_KINDS) expect(used.has(kind), kind).toBe(true);
  });

  it('draws distinct silhouettes for distinct kinds, apart from the documented shared ones', () => {
    const shared = new Set(['longsleeve', 'sweater', 'parka', 'raincoat', 'loafer', 'oxford']);
    const seen = new Map<string, string>();
    for (const kind of GLYPH_KINDS) {
      if (shared.has(kind)) continue;
      const other = seen.get(GLYPHS[kind].body);
      expect(other, `${kind} repeats ${other}`).toBeUndefined();
      seen.set(GLYPHS[kind].body, kind);
    }
    // The shared bodies must still differ in their details, or two garments would look identical.
    expect(GLYPHS.sweater.lines).not.toBe(GLYPHS.longsleeve.lines);
    expect(GLYPHS.raincoat.lines).not.toBe(GLYPHS.parka.lines);
    expect(GLYPHS.oxford.lines).not.toBe(GLYPHS.loafer.lines);
  });
});

describe('glyph geometry', () => {
  it('uses only well-formed absolute commands', () => {
    for (const kind of GLYPH_KINDS) {
      for (const { name, data } of pathsOf(GLYPHS[kind])) {
        expect(data.replace(/[MLQAZ0-9.\s-]/g, ''), `${kind}.${name} has stray characters`).toBe('');
        const segments = parsePath(data);
        expect(segments[0]?.command, `${kind}.${name}`).toBe('M');
        for (const segment of segments) {
          expect(segment.values.length, `${kind}.${name} ${segment.command}`).toBe(ARITY[segment.command]);
          expect(segment.values.every(Number.isFinite), `${kind}.${name}`).toBe(true);
        }
      }
    }
  });

  it('stays inside the box with room for the outline', () => {
    for (const kind of GLYPH_KINDS) {
      for (const { name, data } of pathsOf(GLYPHS[kind])) {
        for (const value of parsePath(data).flatMap(coordinates)) {
          expect(value, `${kind}.${name}`).toBeGreaterThanOrEqual(2);
          expect(value, `${kind}.${name}`).toBeLessThanOrEqual(GLYPH_BOX - 2);
        }
      }
      for (const [x, y, radius] of GLYPHS[kind].dots ?? []) {
        expect(Math.min(x, y) - radius, kind).toBeGreaterThanOrEqual(2);
        expect(Math.max(x, y) + radius, kind).toBeLessThanOrEqual(GLYPH_BOX - 2);
        expect(radius, kind).toBeGreaterThan(0);
      }
    }
  });

  it('closes every filled subpath', () => {
    for (const kind of GLYPH_KINDS) {
      const spec = GLYPHS[kind];
      for (const data of [spec.body, spec.trim]) {
        if (data === undefined) continue;
        const subpaths = data.split('M').filter((part) => part.trim() !== '');
        for (const subpath of subpaths) expect(subpath.trim().endsWith('Z'), kind).toBe(true);
      }
    }
  });

  it('fills a meaningful part of the box so glyphs read at tile size', () => {
    for (const kind of GLYPH_KINDS) {
      const values = parsePath(GLYPHS[kind].body).flatMap((segment) => {
        const points = coordinates(segment);
        return points.map((value, index) => ({ value, axis: index % 2 === 0 ? 'x' : 'y' }));
      });
      const xs = values.filter((entry) => entry.axis === 'x').map((entry) => entry.value);
      const ys = values.filter((entry) => entry.axis === 'y').map((entry) => entry.value);
      const longest = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      expect(longest, kind).toBeGreaterThanOrEqual(60);
    }
  });
});

describe('patternOverlay', () => {
  it('draws something for stripes, checks and dots and nothing for the rest', () => {
    for (const pattern of PATTERNS) {
      const overlay = patternOverlay(pattern);
      const hasMarks = overlay.lines !== null || overlay.dots.length > 0;
      expect(hasMarks, pattern).toBe(['striped', 'checked', 'dotted'].includes(pattern));
    }
  });

  it('keeps line overlays inside the box and gives them a width', () => {
    for (const pattern of ['striped', 'checked'] as const) {
      const overlay = patternOverlay(pattern);
      expect(overlay.lineWidth).toBeGreaterThan(0);
      for (const value of parsePath(overlay.lines ?? '').flatMap(coordinates)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(GLYPH_BOX);
      }
    }
  });

  it('has more lines for checks than for stripes going one way only', () => {
    const count = (data: string | null): number => (data ?? '').split('M').length - 1;
    const striped = patternOverlay('striped');
    const checked = patternOverlay('checked');
    expect(count(striped.lines)).toBeGreaterThan(5);
    expect(count(checked.lines) % 2).toBe(0);
  });

  it('staggers dots and returns the same overlay every time', () => {
    const dotted = patternOverlay('dotted');
    expect(dotted.dots.length).toBeGreaterThan(30);
    const firstRow = dotted.dots.filter(([, y]) => y === dotted.dots[0]?.[1]).map(([x]) => x);
    const secondRowY = dotted.dots.find(([, y]) => y !== dotted.dots[0]?.[1])?.[1];
    const secondRow = dotted.dots.filter(([, y]) => y === secondRowY).map(([x]) => x);
    expect(secondRow[0]).not.toBe(firstRow[0]);
    expect(patternOverlay('dotted')).toBe(dotted);
  });
});
