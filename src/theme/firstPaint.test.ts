import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { darkColors, lightColors } from './tokens';

/**
 * `public/index.html` is the web page the app loads into. It cannot import the tokens, so it
 * repeats the two page backgrounds for the moment before the JavaScript runs. This keeps the copy
 * honest.
 */
describe('web first paint', () => {
  const html = readFileSync(fileURLToPath(new URL('../../public/index.html', import.meta.url)), 'utf8');
  const block = /<style id="stock-first-paint">([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
  const [light = '', dark = ''] = block.split('@media');

  it('paints the light theme background by default', () => {
    expect(light).toContain(`background-color: ${lightColors.bg};`);
  });

  it('paints the dark theme background when the device asks for dark', () => {
    expect(dark).toMatch(/^\s*\(prefers-color-scheme: dark\)/);
    expect(dark).toContain(`background-color: ${darkColors.bg};`);
  });

  it('keeps the placeholders the Expo export fills in', () => {
    expect(html).toContain('%WEB_TITLE%');
    expect(html).toContain('%LANG_ISO_CODE%');
    expect(html).toContain('<div id="root"></div>');
  });
});
