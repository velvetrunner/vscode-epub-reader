import type { Appearance } from '../shared/appearance';
import { isDark, toCss } from './color';
import { fontFamily, mathTextFamily } from './fonts';
import { LINE_ART } from './images';
import type { Palette } from './palette';

export interface Geometry {
  readonly flow: Appearance['flow'];
  readonly columnWidth: number;
  readonly gap: number;
  /** The side margin of the page. */
  readonly side: number;
  /** The top and bottom margin of the page. */
  readonly edge: number;
  readonly width: number;
  readonly height: number;
}

const NOT_CODE = ':not(pre, code, kbd, samp, tt, pre *, code *, math, math *, svg, svg *)';

/** Formulas always use STIX, whatever the book sets for the text around them. */
const MATH_CSS = `math, math * { font-family: "Reader Math", math !important; }
math mtext, math mtext *, math ms { font-family: var(--reader-math-text) !important; }
math { line-height: normal; text-indent: 0; letter-spacing: normal; word-spacing: normal; overflow-wrap: normal; break-inside: avoid; }
math [href] { color: var(--reader-link); cursor: pointer; }
math[data-reader-wide] { display: block math !important; max-width: 100% !important; overflow: auto hidden !important; touch-action: manipulation; }`;

/** Rules that come before the publisher's, so any rule of the book wins over them. */
export function defaultCss(faces: string): string {
  return `${faces}
:where(html) { font-family: var(--reader-font); line-height: var(--reader-line-height); font-size: calc(16px * var(--reader-scale)); }
:where(a:any-link) { color: var(--reader-link); }
:where(p, li, dd) { widows: 2; orphans: 2; }
:where(h1, h2, h3, h4, h5, h6) { break-after: avoid; line-height: 1.25; }
:where(sup, sub) { line-height: 0; }
:where(table) { border-collapse: collapse; }
:where(pre) { white-space: pre-wrap; }`;
}

/** Custom properties: they change the look without touching the rules. */
export function variables(appearance: Appearance, palette: Palette, page: Geometry): Record<string, string> {
  const width = page.columnWidth / 100;
  const height = page.height / 100;
  return {
    '--reader-scale': String(appearance.size / 100),
    '--reader-font': fontFamily(appearance),
    '--reader-math-text': mathTextFamily(appearance),
    '--reader-line-height': String(appearance.lineHeight / 100),
    '--reader-text': toCss(palette.text),
    '--reader-background': toCss(palette.background),
    '--reader-link': toCss(palette.link),
    '--reader-vw': `${width}px`,
    '--reader-vh': `${height}px`,
    '--reader-vmin': `${Math.min(width, height)}px`,
    '--reader-vmax': `${Math.max(width, height)}px`,
  };
}

/** A book with a fixed layout keeps everything but the font of its formulas. */
export const fixedCss = `html { background: var(--reader-background); } [data-reader-note] { display: none !important; }
${MATH_CSS}`;

/** Rules that come after the publisher's and win over them. */
export function forcedCss(appearance: Appearance, palette: Palette, page: Geometry, forceFont: boolean): string {
  const rules = [
    `html { color: var(--reader-text) !important; background: var(--reader-background) !important; color-scheme: ${isDark(palette.background) ? 'dark' : 'light'} !important; }`,
    'body { background: none !important; }',
    '[data-reader-note] { display: none !important; }',
    'html, body { writing-mode: horizontal-tb !important; }',
    MATH_CSS,
    page.flow === 'pages' ? pagesCss(page) : scrollCss(page),
  ];
  if (isDark(palette.background)) rules.push(`[${LINE_ART}] { filter: invert(1) !important; }`);
  if (forceFont || appearance.override) rules.push(`body, body *${NOT_CODE} { font-family: var(--reader-font) !important; }`);
  if (appearance.override) rules.push('body, p, li, dt, dd, div, blockquote, td, th { line-height: var(--reader-line-height) !important; }');
  if (palette.highContrast) {
    rules.push('body * { color: inherit !important; } body *:not(math *), body [mathbackground] { background-color: transparent !important; } body * { border-color: currentColor !important; text-shadow: none !important; }');
    rules.push('body a:any-link, body a:any-link * { color: var(--reader-link) !important; text-decoration: underline !important; }');
  }
  return rules.join('\n');
}

function pagesCss({ columnWidth, gap, side, edge, height }: Geometry): string {
  return `html {
  box-sizing: border-box !important; position: static !important; margin: 0 !important; border: 0 !important;
  width: auto !important; min-width: 0 !important; max-width: none !important;
  height: ${height}px !important; min-height: 0 !important; max-height: none !important;
  padding: ${edge}px ${side}px !important; overflow: hidden !important; touch-action: pinch-zoom !important;
  column-width: ${columnWidth}px !important; column-count: auto !important; column-gap: ${gap}px !important; column-fill: auto !important; column-rule: none !important;
  overflow-wrap: break-word;
}
html::after { content: "" !important; position: absolute !important; top: 0; inset-inline-start: calc(var(--reader-extent, 1px) - 1px); width: 1px; height: 1px; }
body {
  margin: 0 !important; padding: 0 !important; width: auto !important; min-width: 0 !important; max-width: none !important;
  height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; position: static !important; columns: auto !important;
}
img, svg, video { max-width: 100% !important; max-height: ${height - 2 * edge}px !important; object-fit: contain; break-inside: avoid; box-sizing: border-box; }
table { max-width: 100%; }`;
}

function scrollCss({ columnWidth, side, edge }: Geometry): string {
  return `html { margin: 0 !important; padding: 0 !important; height: auto !important; max-width: none !important; width: auto !important; overflow: auto !important; touch-action: manipulation !important; }
body {
  box-sizing: content-box !important; margin: 0 auto !important; padding: ${edge}px ${side}px !important;
  width: auto !important; max-width: ${columnWidth}px !important; height: auto !important; overflow-wrap: break-word; columns: auto !important;
}
img, svg, video { max-width: 100% !important; object-fit: contain; box-sizing: border-box; }`;
}
