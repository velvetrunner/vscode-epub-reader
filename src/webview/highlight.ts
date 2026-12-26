import { isDark, toCss } from './color';
import type { Palette } from './palette';

const MATCH = 'reader-match';
const CURRENT = 'reader-current';

/** The matches get their colors without a change in the elements of the book. Every pair passes WCAG AA. */
export function highlightCss({ highContrast, text, background, link }: Palette): string {
  const [match, current] = highContrast
    ? [`color: ${toCss(background)}; background-color: ${toCss(link)};`, `color: ${toCss(background)}; background-color: ${toCss(text)};`]
    : [isDark(background) ? 'color: #fff; background-color: #6b5200;' : 'color: #1b1b1b; background-color: #ffe27a;', 'color: #000; background-color: #ffa23a;'];
  return `::highlight(${MATCH}) { ${match} } ::highlight(${CURRENT}) { ${current} text-decoration: underline; }`;
}

export function highlight(doc: Document, matches: readonly Range[], current: Range | null): void {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  const highlights = view?.CSS.highlights;
  if (!view || !highlights) return;
  highlights.set(MATCH, new view.Highlight(...matches));
  const strong = new view.Highlight(...(current ? [current] : []));
  strong.priority = 1;
  highlights.set(CURRENT, strong);
}
