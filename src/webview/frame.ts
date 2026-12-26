import type { Section } from '../vendor/foliate-js/epub';
import type { Book } from './book';
import { forwardKeys } from './keys';

/**
 * WebKit does not dispatch events in a frame without allow-scripts (https://bugs.webkit.org/show_bug.cgi?id=218086).
 * There the CSP and the sanitizer alone keep the book's scripts from running.
 */
const isWebKit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);

/** The isolated frame that shows one section of the book. */
export class BookFrame {
  readonly element = document.createElement('iframe');
  #themeStyle: HTMLStyleElement | undefined;
  #section: Section | undefined;

  constructor(
    private readonly book: Book,
    private readonly openExternal: (url: string) => void,
  ) {
    this.element.className = 'book';
    this.element.title = book.title;
    this.element.setAttribute('sandbox', isWebKit ? 'allow-same-origin allow-scripts' : 'allow-same-origin');
    // VS Code focuses the page; the reader wants the book.
    window.addEventListener('focus', () => this.element.focus());
    new MutationObserver(() => this.#applyTheme()).observe(document.body, { attributeFilter: ['class'] });
  }

  async showSection(section: Section, fragment = ''): Promise<void> {
    if (section !== this.#section) await this.#load(section);
    const doc = this.element.contentDocument;
    const target = fragment ? (doc?.getElementById(fragment) ?? doc?.getElementsByName(fragment)[0]) : doc?.documentElement;
    target?.scrollIntoView();
  }

  async #load(section: Section): Promise<void> {
    const previous = this.#section;
    this.#section = section;
    const url = await section.load();
    if (!url) throw new Error(`the chapter ${section.id} is missing`);
    // Another chapter was asked for while this one was being prepared.
    if (this.#section !== section) return section.unload();
    await new Promise<void>(resolve => {
      this.element.addEventListener('load', () => resolve(), { once: true });
      this.element.src = url;
    });
    previous?.unload();
    const doc = this.element.contentDocument;
    if (!doc) throw new Error(`the chapter ${section.id} cannot be shown`);
    forwardKeys(doc, window);
    doc.addEventListener('click', event => this.#followLink(event));
    this.#themeStyle = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style') as HTMLStyleElement;
    (doc.head ?? doc.documentElement).prepend(this.#themeStyle);
    this.#applyTheme();
  }

  #applyTheme(): void {
    if (!this.#themeStyle) return;
    const { color, backgroundColor } = getComputedStyle(document.body);
    this.#themeStyle.textContent = `:root { color: ${color}; background: ${backgroundColor}; } a:any-link { color: inherit; }`;
  }

  /** The frame never navigates by itself: a link opens outside, or shows another chapter. */
  #followLink(event: MouseEvent): void {
    const link = (event.target as Element | null)?.closest?.('a');
    const href = link?.getAttribute('href') ?? link?.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!link || !href) return;
    event.preventDefault();
    if (this.book.epub.isExternal(href)) return this.openExternal(href);
    const target = this.#section && this.book.resolve(this.#section, href);
    if (target) void this.showSection(target.section, target.fragment);
  }
}
