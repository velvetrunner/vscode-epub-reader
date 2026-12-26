/**
 * Adapts the publisher's CSS to the reader. Fixed font sizes are multiplied by the reader's text size, viewport
 * units mean the visible column, and page breaks become column breaks.
 */
const KEYWORDS: Record<string, number> = { 'xx-small': 0.5625, 'x-small': 0.625, small: 0.8125, medium: 1, large: 1.125, 'x-large': 1.5, 'xx-large': 2, 'xxx-large': 3 };
const PX: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

const FONT_FACE = /(@font-face\s*\{[^}]*\})/i;
const DECLARATION = /(^|[{;\s])(-epub-)?([a-z-]+)(\s*:\s*)([^;{}]+)/gi;
const LENGTH = /(?<![\w.#-])(\d*\.?\d+)(px|pt|pc|in|cm|mm)\b/gi;
const KEYWORD = /(?<![\w-])(xxx-large|xx-large|x-large|large|medium|xx-small|x-small|small)(?![\w-])/i;
const VIEWPORT = /(?<![\w.#-])(-?\d*\.?\d+)(vw|vh|vmin|vmax)\b/gi;
const URL_OR_STRING = /url\([^)]*\)|"[^"]*"|'[^']*'/i;

export function adaptCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(FONT_FACE)
    .map(part => (FONT_FACE.test(part) ? part : adaptRules(part)))
    .join('');
}

function adaptRules(css: string): string {
  return css.replace(DECLARATION, (_, before: string, _prefix: string | undefined, name: string, colon: string, value: string) => {
    const breaks = /^(?:page-)?(break-(?:before|after))$/i.exec(name)?.[1];
    if (breaks) return `${before}${breaks}${colon}${value.replace(/(?<![\w-])(always|page|left|right|recto|verso)(?![\w-])/i, 'column')}`;
    return `${before}${name}${colon}${adaptValue(name.toLowerCase(), value)}`;
  });
}

function adaptValue(name: string, value: string): string {
  if (name === 'font-family') return withFallback(value);
  if (name === 'font-size') return scaled(value, true);
  if (name === 'line-height') return scaled(value, false);
  // A size keyword counts only when the shorthand has no other size; it can also be a part of a family name.
  if (name === 'font') return scaled(withFallback(value), !/\d(em|rem|ex|ch|%|px|pt|pc|in|cm|mm)/i.test(value));
  if (URL_OR_STRING.test(value)) return value;
  return value.replace(VIEWPORT, (_, n: string, unit: string) => `calc(${n} * var(--reader-${unit.toLowerCase()}))`);
}

function scaled(value: string, keywords: boolean): string {
  let result = value.replace(LENGTH, (_, n: string, unit: string) => `calc(${round(Number(n) * (PX[unit.toLowerCase()] ?? 1))}px * var(--reader-scale))`);
  if (keywords) result = result.replace(KEYWORD, word => `calc(${16 * (KEYWORDS[word.toLowerCase()] ?? 1)}px * var(--reader-scale))`);
  return result;
}

/** Letters that the book's font lacks, such as ṃ or ṣ, come from the reader's font and not from a random one. */
function withFallback(value: string): string {
  if (/(?<![\w-])(inherit|initial|unset|revert|monospace|sans-serif|cursive|fantasy|system-ui|caption|icon|menu|status-bar)(?![\w-])|var\(/i.test(value)) return value;
  const end = /\s*(!\s*important\s*)?$/i.exec(value)?.[0] ?? '';
  const list = value.slice(0, value.length - end.length).replace(/,?\s*(?<![\w"'-])serif\s*$/i, '');
  // What is left can be the size alone: "font: 1em serif".
  const separator = !list.trim() || /(\d|%|[a-z]\)|\d(em|rem|ex|ch|px|pt|pc|in|cm|mm))$/i.test(list.trim()) ? ' ' : ', ';
  return `${list}${separator}var(--reader-font)${end}`;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
