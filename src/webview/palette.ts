import type { Appearance } from '../shared/appearance';
import { contrast, isDark, mix, parseColor, readable, toCss, type Rgb } from './color';

export interface Palette {
  readonly text: Rgb;
  readonly background: Rgb;
  readonly link: Rgb;
  /** Every color comes from the palette, as in the high contrast themes of VS Code. */
  readonly highContrast: boolean;
}

const FIXED: Record<Exclude<Appearance['palette'], 'auto'>, Palette> = {
  light: { text: [27, 27, 27], background: [255, 255, 255], link: [11, 87, 164], highContrast: false },
  sepia: { text: [59, 47, 32], background: [246, 236, 217], link: [122, 62, 0], highContrast: false },
  dark: { text: [214, 211, 205], background: [28, 28, 30], link: [138, 180, 248], highContrast: false },
};

export function currentPalette(choice: Appearance['palette']): Palette {
  return choice === 'auto' ? themePalette() : FIXED[choice];
}

/** The colors of the VS Code theme. A theme with weak contrast gets a stronger shade of the same color. */
function themePalette(): Palette {
  const highContrast = document.body.matches('.vscode-high-contrast, .vscode-high-contrast-light');
  const background = themeColor('--vscode-editor-background', [255, 255, 255]);
  const text = themeColor('--vscode-editor-foreground', isDark(background) ? [255, 255, 255] : [0, 0, 0]);
  const link = themeColor('--vscode-textLink-foreground', text);
  const ratio = highContrast ? 7 : 4.5;
  return { text: readable(text, background, ratio), background, link: readable(link, background, ratio), highContrast };
}

function themeColor(name: string, fallback: Rgb): Rgb {
  const probe = document.createElement('span');
  probe.style.color = `var(${name}, ${toCss(fallback)})`;
  document.body.append(probe);
  const color = parseColor(getComputedStyle(probe).color);
  probe.remove();
  if (!color) return fallback;
  return [color[0], color[1], color[2]];
}

/**
 * A dark palette turns the book's black and gray text into its own text color, or a gray as strong as the original.
 * Other colors get only as light as they need to be, so they stay recognizable.
 */
function shade(color: Rgb, background: Rgb, darkText: Rgb | null): Rgb {
  const neutral = Math.max(...color) - Math.min(...color) < 32;
  if (!darkText || !neutral || contrast(color, background) >= 7) return readable(color, background);
  const strength = Math.min(contrast(color, [255, 255, 255]), contrast(darkText, background));
  return strength >= 7 ? readable(darkText, background) : readable(color, background, Math.max(4.5, strength));
}

const COLORED = 'data-reader-color';
/** Elements that show their color without a text of their own. */
const COLORED_ALONE = new Set(['li', 'hr', 'reader-player', 'reader-film']);
const originals = new WeakMap<Element, string | null>();

/**
 * Keeps the publisher's colors where they can be read, and shifts the shade of the others until the text passes
 * WCAG AA. In dark palettes light boxes lose their background.
 */
export function fixColors(doc: Document, palette: Palette): void {
  for (const element of doc.querySelectorAll<HTMLElement>(`[${COLORED}]`)) {
    const style = originals.get(element);
    if (style) element.setAttribute('style', style);
    else element.removeAttribute('style');
    element.removeAttribute(COLORED);
  }
  const view = doc.defaultView;
  if (palette.highContrast || !doc.body || !view) return;
  const dark = isDark(palette.background);
  const changes: [HTMLElement, string | null, boolean][] = [];

  const visit = (element: Element, under: Rgb) => {
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') return;
    const style = view.getComputedStyle(element);
    let background = under;
    let drop = false;
    const own = parseColor(style.backgroundColor);
    // A background in the color of the text draws a line, as in formulas that cancel something.
    if (own && own[3] > 0 && style.backgroundColor !== style.color) {
      const color = mix(under, [own[0], own[1], own[2]], own[3]);
      if (dark && !isDark(color)) drop = true;
      else background = color;
    }
    let color: string | null = null;
    if ([...element.childNodes].some(node => node.nodeType === 3 && node.nodeValue?.trim()) || COLORED_ALONE.has(element.localName)) {
      const text = parseColor(style.color);
      if (text) {
        const seen = mix(background, [text[0], text[1], text[2]], text[3]);
        const fixed = shade(seen, background, dark ? palette.text : null);
        if (toCss(fixed) !== toCss(seen)) color = toCss(fixed);
      }
    }
    if (color || drop) changes.push([element as HTMLElement, color, drop]);
    for (const child of element.children) visit(child, background);
  };
  visit(doc.body, palette.background);

  for (const [element, color, drop] of changes) {
    originals.set(element, element.getAttribute('style'));
    element.setAttribute(COLORED, '');
    if (color) element.style.setProperty('color', color, 'important');
    if (drop) element.style.setProperty('background', 'none', 'important');
  }
}
