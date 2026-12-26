import type { Appearance } from '../shared/appearance';
import type { Book } from './book';
import { fontFaces } from './fonts';
import { currentPalette, fixColors } from './palette';
import { defaultCss, forcedCss, variables, type Geometry } from './readerCss';

const XHTML = 'http://www.w3.org/1999/xhtml';

const FONT_WAIT = 1000;
const atMost = (ms: number, wait: Promise<unknown>) => Promise.race([wait, new Promise(resolve => setTimeout(resolve, ms))]);

/** The reader's styles in one loaded chapter. */
export class BookStyle {
  readonly #root: HTMLElement;
  readonly #defaults: HTMLStyleElement;
  readonly #forced: HTMLStyleElement;

  constructor(
    private readonly book: Book,
    private readonly doc: Document,
    private readonly fonts: string,
  ) {
    this.#root = doc.documentElement;
    this.#defaults = doc.createElementNS(XHTML, 'style') as HTMLStyleElement;
    this.#forced = doc.createElementNS(XHTML, 'style') as HTMLStyleElement;
    const head = doc.head ?? doc.documentElement;
    if (!book.fixedLayout) head.prepend(this.#defaults);
    head.append(this.#forced);
  }

  /** The first styling of a chapter. `layout` runs each time the size of the text may have changed. */
  async prepare(appearance: Appearance, layout: () => void): Promise<void> {
    if (!this.book.fixedLayout) this.#defaults.textContent = defaultCss('');
    layout();
    this.#scaleRoot(appearance);
    // A slow font does not hold back the book. When it arrives later, the chapter is laid out again.
    await atMost(FONT_WAIT, this.applyFonts(appearance));
    layout();
    // Fonts load only when some text needs them, which is after the first layout.
    await atMost(FONT_WAIT, this.doc.fonts.ready);
    layout();
  }

  async applyFonts(appearance: Appearance): Promise<void> {
    if (this.book.fixedLayout) return;
    const css = defaultCss(await fontFaces(this.fonts, appearance));
    if (this.#defaults.textContent !== css) this.#defaults.textContent = css;
  }

  apply(appearance: Appearance, page: Geometry): void {
    const palette = currentPalette(appearance.palette);
    for (const [name, value] of Object.entries(variables(appearance, palette, page))) this.#root.style.setProperty(name, value);
    const css = this.book.fixedLayout ? 'html { background: var(--reader-background); } [data-reader-note] { display: none !important; }' : forcedCss(appearance, palette, page, !this.book.hasFonts);
    if (this.#forced.textContent !== css) this.#forced.textContent = css;
  }

  applyColors(appearance: Appearance, page: Geometry): void {
    this.apply(appearance, page);
    if (!this.book.fixedLayout) fixColors(this.doc, currentPalette(appearance.palette));
  }

  /** A root size such as 62.5% is the base of the book's rem units, so keep it and only scale it. */
  #scaleRoot(appearance: Appearance): void {
    if (this.book.fixedLayout) return;
    const { style } = this.#root;
    style.setProperty('--reader-scale', '1');
    const size = parseFloat(getComputedStyle(this.#root).fontSize);
    style.setProperty('font-size', `calc(${size}px * var(--reader-scale))`, 'important');
    style.setProperty('--reader-scale', String(appearance.size / 100));
  }
}
