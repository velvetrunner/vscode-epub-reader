import TEX_CSS from 'temml/dist/Temml-STIX2.css';
import type { Appearance } from '../shared/appearance';
import type { Book } from './book';
import { isDark } from './color';
import { repairConjuncts } from './conjuncts';
import { fontFaces } from './fonts';
import { highlightCss } from './highlight';
import { markLineArt } from './images';
import { MathLayout } from './math';
import { currentPalette, fixColors, type Palette } from './palette';
import { defaultCss, fixedCss, forcedCss, variables, type Geometry } from './readerCss';

const XHTML = 'http://www.w3.org/1999/xhtml';

const FONT_WAIT = 1000;
const atMost = (ms: number, wait: Promise<unknown>) => Promise.race([wait, new Promise(resolve => setTimeout(resolve, ms))]);

/** The reader's styles in one loaded chapter. */
export class BookStyle {
  readonly #root: HTMLElement;
  readonly #defaults: HTMLStyleElement;
  readonly #forced: HTMLStyleElement;
  readonly #math: MathLayout;
  /** Grows when fonts arrive, because the size of the formulas depends on them. */
  #fontsLoaded = 0;
  #repairedFor = '';

  constructor(
    private readonly book: Book,
    private readonly doc: Document,
    private readonly fonts: string,
  ) {
    this.#root = doc.documentElement;
    this.#defaults = doc.createElementNS(XHTML, 'style') as HTMLStyleElement;
    this.#forced = doc.createElementNS(XHTML, 'style') as HTMLStyleElement;
    const head = doc.head ?? doc.documentElement;
    head.prepend(this.#defaults);
    head.append(this.#forced);
    this.#math = new MathLayout(doc);
    doc.fonts.addEventListener('loadingdone', () => this.#fontsLoaded++);
  }

  /** The first styling of a chapter. `layout` runs each time the size of the text may have changed. */
  async prepare(appearance: Appearance, layout: () => void): Promise<void> {
    this.#defaults.textContent = this.#defaultCss('');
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
    if (this.book.fixedLayout && this.#math.isEmpty) return;
    const css = this.#defaultCss(await fontFaces(this.fonts, appearance, !this.#math.isEmpty));
    if (this.#defaults.textContent !== css) this.#defaults.textContent = css;
  }

  #defaultCss(faces: string): string {
    const css = this.book.fixedLayout ? faces : defaultCss(faces);
    return this.doc.querySelector('[data-reader-tex]') ? `${css}\n${TEX_CSS}` : css;
  }

  apply(appearance: Appearance, page: Geometry): void {
    const palette = currentPalette(appearance.palette);
    for (const [name, value] of Object.entries(variables(appearance, palette, page))) this.#root.style.setProperty(name, value);
    const css = `${this.book.fixedLayout ? fixedCss : forcedCss(appearance, palette, page, !this.book.hasFonts)}\n${highlightCss(palette)}`;
    if (this.#forced.textContent !== css) this.#forced.textContent = css;
    const fonts = [appearance.font, appearance.devanagari, appearance.override, this.#fontsLoaded].join();
    if (this.#repairedFor !== fonts) {
      this.#repairedFor = fonts;
      repairConjuncts(this.doc);
    }
    const key = [appearance.size, appearance.font, page.columnWidth, this.#fontsLoaded].join();
    if (this.#math.layout(key, page.columnWidth)) this.#fixColors(palette);
  }

  applyColors(appearance: Appearance, page: Geometry): void {
    this.apply(appearance, page);
    this.#fixColors(currentPalette(appearance.palette));
  }

  #fixColors(palette: Palette): void {
    if (this.book.fixedLayout) return;
    fixColors(this.doc, palette);
    if (isDark(palette.background)) markLineArt(this.doc);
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
