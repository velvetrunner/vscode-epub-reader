import type { Appearance } from '../shared/appearance';
import type { Position, Progress, Strings } from '../shared/protocol';
import type { Section, TocItem } from '../vendor/foliate-js/epub';
import { anchorRect, cfiSection, firstVisible, fromCfi, toCfi } from './anchor';
import type { Book, Target } from './book';
import { BookStyle } from './bookStyle';
import { ChapterText } from './bookText';
import { find, fold, foldQuery, type Folded, type Match } from './fold';
import { highlight } from './highlight';
import { forwardKeys } from './keys';
import { clickWithEnter, linkAt } from './links';
import { findFragment, flatten, Marks } from './marks';
import { NotePopup } from './notePopup';
import { noteReference } from './notes';
import { currentPalette } from './palette';
import { BookProgress } from './progress';
import type { Geometry } from './readerCss';
import { SANDBOX } from './sandbox';
import { MOST_RESULTS, type Result } from './search';

/** Two columns need at least this many ems each. */
const NARROWEST_COLUMN = 18;

/** A place in the current chapter: a text position, or a part of the chapter from 0 to 1. */
type Anchor = Range | number;

/** Why the place changed: a page turn or a jump, a scroll, or something that needs no message, such as opening the book or a new size of the window. */
export type Reason = 'turn' | 'scroll' | 'silent';

export interface Location extends Progress {
  /** The entry of the table of contents for this place. */
  readonly entry: TocItem | null;
}

/** Whether the target is in a wide formula that can still scroll in this direction. */
function scrollsSideways(target: EventTarget | null, direction: 1 | -1): boolean {
  const formula = (target as Element | null)?.closest?.('math[data-reader-wide]');
  if (!formula) return false;
  return direction === 1 ? formula.scrollLeft + formula.clientWidth < formula.scrollWidth - 1 : formula.scrollLeft > 1;
}

/** The text of a shown document, and where the search found something in it. */
class Matches {
  readonly #folded: Folded;
  #query = '';
  list: Match[] = [];

  constructor(
    readonly doc: Document,
    readonly text = new ChapterText(doc),
  ) {
    this.#folded = fold(text.text);
  }

  search(query: string): this {
    if (query === this.#query) return this;
    this.#query = query;
    this.list = [];
    for (const match of find(this.#folded, query)) if (this.list.push(match) === MOST_RESULTS) break;
    return this;
  }

  range(ordinal: number): Range | null {
    const match = this.list[ordinal];
    return match ? this.text.range(match.start, match.end) : null;
  }

  mark(current: number | null): void {
    const ranges = this.list.flatMap((_, ordinal) => (ordinal === current ? [] : (this.range(ordinal) ?? [])));
    highlight(this.doc, ranges, current === null ? null : this.range(current));
  }
}

/** The isolated frame that shows one chapter of the book, as pages or as a scroll. */
export class BookFrame {
  readonly element = document.createElement('iframe');
  readonly #progress: BookProgress;
  readonly #pageList: Marks<string>;
  readonly contents: Marks<TocItem>;
  readonly #note: NotePopup;
  /** Where to return when the note is closed. */
  #reference: HTMLElement | undefined;
  #section: Section | undefined;
  #anchor: Anchor = 0;
  #page = 0;
  #pages = 1;
  #geometry: Geometry | undefined;
  /** The scroll offset that the reader itself set, to tell it from a scroll by the person or the browser. */
  #expected = 0;
  #busy = false;
  #loading: Promise<void> | undefined;
  /** What the search looks for, as `foldQuery` gives it. */
  #query = '';
  #matches: Matches | undefined;
  #style: BookStyle | undefined;
  #lastWheel = 0;
  #lastWheelTurn = 0;
  #scrollTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly book: Book,
    private appearance: Appearance,
    private readonly fonts: string,
    private readonly stage: HTMLElement,
    strings: Strings,
    private readonly events: {
      openExternal(url: string): void;
      moved(location: Location, reason: Reason): void;
      noteOpened(text: string, language: string | null): void;
    },
  ) {
    this.#progress = new BookProgress(book);
    this.#pageList = new Marks(book, flatten(book.epub.pageList).flatMap(({ label, href }) => (label?.trim() ? [[href, label.trim()] as const] : [])));
    this.contents = new Marks(book, flatten(book.epub.toc).map(item => [item.href, item] as const));
    this.#note = new NotePopup(stage, book, fonts, strings, {
      opened: events.noteOpened,
      closed: () => this.focus(),
      follow: target => this.#goTo(target),
      openExternal: events.openExternal,
    });
    this.element.className = 'book';
    this.element.title = book.title;
    this.element.setAttribute('sandbox', SANDBOX);
    new MutationObserver(() => this.#applyColors()).observe(document.body, { attributeFilter: ['class'] });
    // The variables of the theme change on the root element.
    new MutationObserver(() => this.#applyColors()).observe(document.documentElement, { attributeFilter: ['style'] });
    new ResizeObserver(() => {
      this.#note.close();
      this.#layout();
    }).observe(stage);
    stage.addEventListener('wheel', event => this.#onWheel(event), { passive: false });
    document.addEventListener('keydown', event => {
      // Keys from the book arrive here too, as copies for VS Code.
      if (!event.isTrusted) return;
      // VS Code can focus the page and leave the book only marked as its active element. The keys then stop at the frame.
      if (event.target === document.body || event.target === this.element) this.#onKey(event);
    });
    stage.addEventListener('click', event => {
      if (event.target === stage) this.#onMargin(event.offsetX < stage.clientWidth / 2 ? -1 : 1);
    });
  }

  /** Puts the focus in the book, or in the open note. A closed note gives it back to its reference. */
  focus(): void {
    if (this.#note.isOpen) return;
    this.element.focus();
    // The line above does nothing when the frame is already the active element of the page.
    if (document.hasFocus()) this.element.contentWindow?.focus();
    const reference = this.#reference;
    this.#reference = undefined;
    if (reference?.ownerDocument === this.#doc) reference.focus({ preventScroll: true });
  }

  /** Follows an entry of the table of contents. */
  open(href: string): void {
    const target = this.book.locate(href);
    if (target) this.#goTo(target);
  }

  /** The text to search for, when the person has selected a word or two. */
  get selectedText(): string {
    const text = this.#doc?.getSelection()?.toString().trim() ?? '';
    return text.length <= 100 && !/[\r\n]/.test(text) ? text : '';
  }

  /** Marks what the search found. An empty query removes the marks. */
  mark(query: string): void {
    this.#query = foldQuery(query);
    this.#find()?.mark(null);
    const note = this.#note.document;
    if (note && !this.#query) highlight(note, [], null);
  }

  /** Shows one result of the search for `query`, also when its marks were removed. */
  async showResult({ section, ordinal, note }: Result, query: string): Promise<void> {
    this.#query = foldQuery(query);
    if (this.#note.isOpen) this.#note.close();
    this.#reference = undefined;
    if (note) return this.#showInNote(section, ordinal, note);
    const place = () => this.#find()?.range(ordinal) ?? null;
    const shown = section === this.#section && !this.#busy ? place() : null;
    if (shown && this.#isVisible(shown)) this.#report('turn');
    else if (!(await this.#show(section, () => place() ?? 0))) return;
    else this.#lower();
    this.#find()?.mark(ordinal);
  }

  /** The result is in a footnote that shows only over the page, so open it at its reference. */
  async #showInNote(section: Section, ordinal: number, id: string): Promise<void> {
    const reference = (doc: Document) =>
      [...doc.querySelectorAll('a[href]')].find(link => {
        const target = this.book.resolve(section, link.getAttribute('href') ?? '');
        return target?.section === section && target.fragment === id;
      });
    const start = (doc: Document) => {
      const range = doc.createRange();
      range.setStart(reference(doc) ?? doc.body, 0);
      return range;
    };
    const doc = this.#doc;
    if (section !== this.#section || this.#busy || !doc || !this.#isVisible(start(doc))) {
      if (!(await this.#show(section, start))) return;
    } else this.#report('turn');
    const matches = this.#find();
    const link = this.#doc && reference(this.#doc);
    const own = matches?.text.notes.find(part => part.id === id);
    if (!matches || !own) return;
    matches.mark(null);
    const query = this.#query;
    await this.#openNote({ section, fragment: id }, link ?? null, true);
    const popup = this.#note.document;
    if (!popup || query !== this.#query) return;
    const before = matches.list.filter((match, index) => index < ordinal && match.start >= own.start).length;
    new Matches(popup).search(query).mark(before);
  }

  /** The matches in the shown chapter. */
  #find(): Matches | undefined {
    const doc = this.#doc;
    if (!doc?.body) return undefined;
    if (this.#matches?.doc !== doc) {
      if (!this.#query) return undefined;
      this.#matches = new Matches(doc);
    }
    return this.#matches?.search(this.#query);
  }

  #isVisible(range: Range): boolean {
    const rect = anchorRect(range);
    if (!rect || !this.#geometry) return false;
    const { width, height } = this.#geometry;
    return rect.left >= 0 && rect.right <= width && rect.top >= 0 && rect.bottom <= height;
  }

  /** Scrolling puts a place at the very top. A result needs some text before it. */
  #lower(): void {
    const root = this.#doc?.scrollingElement;
    if (this.#paged || !root) return;
    this.#toOffset(root, Math.max(0, root.scrollTop - Math.round(root.clientHeight / 3)));
    this.#settle('silent');
  }

  /** Shows the stored position, or the start of the book. */
  async restore(position: Position | null): Promise<void> {
    const section = position && cfiSection(position.cfi, this.book.readingOrder);
    if (section) {
      await this.#show(section, doc => fromCfi(doc, section, position.cfi) ?? this.#progress.place(position.fraction).within, 'silent');
    } else if (position?.fraction) {
      const place = this.#progress.place(position.fraction);
      await this.#show(place.section, () => place.within, 'silent');
    } else {
      await this.#show(this.book.firstSection(), () => 0, 'silent');
    }
  }

  async setAppearance(appearance: Appearance): Promise<void> {
    this.appearance = appearance;
    this.#note.close();
    await this.#style?.applyFonts(appearance);
    this.#layout();
    this.#applyColors();
  }

  get #doc(): Document | null {
    return this.element.contentDocument;
  }

  get #paged(): boolean {
    return this.appearance.flow === 'pages' && !this.book.fixedLayout;
  }

  async #show(section: Section, find: (doc: Document) => Anchor, reason: Reason = 'turn'): Promise<boolean> {
    // A link clicked while a chapter still loads is followed after that.
    if (this.#busy) await this.#loading?.catch(() => undefined);
    if (this.#busy) return false;
    if (section !== this.#section) {
      this.#busy = true;
      const focused = document.activeElement === this.element;
      try {
        await (this.#loading = this.#load(section));
      } finally {
        this.#busy = false;
      }
      if (focused) this.element.focus();
    }
    const doc = this.#doc;
    if (!doc) return false;
    this.#anchor = find(doc);
    this.#toAnchor();
    this.#report(reason);
    this.element.classList.remove('loading');
    return true;
  }

  async #load(section: Section): Promise<void> {
    const url = await section.load();
    if (!url) throw new Error(`the chapter ${section.id} is missing`);
    this.element.classList.add('loading');
    await new Promise<void>(resolve => {
      this.element.addEventListener('load', () => resolve(), { once: true });
      this.element.src = url;
    });
    this.#section?.unload();
    this.#section = section;
    const doc = this.#doc;
    if (!doc) throw new Error(`the chapter ${section.id} cannot be shown`);

    doc.addEventListener('keydown', event => this.#onKey(event));
    doc.addEventListener('keydown', clickWithEnter);
    forwardKeys(doc, window);
    doc.addEventListener('click', event => this.#onClick(event));
    doc.addEventListener('wheel', event => this.#onWheel(event), { passive: false });
    doc.addEventListener('scroll', () => this.#onScroll());
    doc.addEventListener('focusin', event => this.#onFocus(event));

    this.#style = new BookStyle(this.book, doc, this.fonts);
    this.#anchor = 0;
    await this.#style.prepare(this.appearance, () => this.#layout());
    doc.fonts.addEventListener('loadingdone', () => {
      if (this.#doc === doc) this.#layout();
    });
    this.#applyColors();
    if (this.#query) this.#find()?.mark(null);
  }

  /** Fits the pages into the editor and returns to the same text. */
  #layout(): void {
    const doc = this.#doc;
    const { clientWidth: width, clientHeight: height } = this.stage;
    if (!doc || !this.#style || width < 50 || height < 50) return;
    const page = (this.#geometry = this.#measure(width, height));
    this.element.style.width = `${page.width}px`;
    this.#style.apply(this.appearance, page);
    if (this.#paged) {
      const root = doc.documentElement;
      if (doc.body) root.style.direction = getComputedStyle(doc.body).direction;
      root.style.removeProperty('--reader-extent');
      const step = page.columnWidth + page.gap;
      const columns = Math.round(page.width / step);
      const used = Math.max(1, Math.ceil((doc.scrollingElement!.scrollWidth - page.side - 2) / step));
      this.#pages = Math.max(1, Math.ceil(used / columns));
      root.style.setProperty('--reader-extent', `${this.#pages * page.width}px`);
    }
    this.#toAnchor();
    // The same place is another part of the chapter when the number of pages changes.
    if (!this.#busy) this.#report('silent');
  }

  #measure(width: number, height: number): Geometry {
    const { size, columns, flow } = this.appearance;
    const em = (16 * size) / 100;
    const side = Math.round(Math.min(48, Math.max(16, width * 0.04)));
    const edge = Math.round(Math.min(56, Math.max(16, height * 0.06)));
    const gap = 2 * side;
    const wanted = Math.round(this.appearance.width * em);
    if (!this.#paged) return { flow: 'scroll', columnWidth: Math.min(wanted, width - gap), gap, side, edge, width, height };
    const count = columns === 2 && Math.floor(width / 2) - gap >= NARROWEST_COLUMN * em ? 2 : 1;
    const columnWidth = Math.min(wanted, Math.floor(width / count) - gap);
    return { flow, columnWidth, gap, side, edge, width: count * (columnWidth + gap), height };
  }

  #applyColors(): void {
    const palette = currentPalette(this.appearance.palette);
    this.stage.style.backgroundColor = `rgb(${palette.background.join(' ')})`;
    if (this.#doc && this.#geometry) this.#style?.applyColors(this.appearance, this.#geometry);
  }

  // Movement

  /** The next or previous page or screen; at the edge of the chapter, the neighbouring chapter. */
  async #turn(step: 1 | -1): Promise<void> {
    this.#note.close();
    const root = this.#doc?.scrollingElement;
    if (this.#busy || !root) return;
    if (this.#paged) {
      const page = this.#page + step;
      if (page < 0 || page >= this.#pages) return this.#chapter(step, step === -1);
      this.#toPage(page);
      this.#settle();
      return;
    }
    const atEdge = step === 1 ? root.scrollTop + root.clientHeight >= root.scrollHeight - 1 : root.scrollTop <= 1;
    if (atEdge) return this.#chapter(step, step === -1);
    root.scrollBy({ top: step * root.clientHeight * 0.9, behavior: 'instant' });
  }

  async #chapter(step: 1 | -1, toEnd = false): Promise<void> {
    const next = this.#section && this.book.neighbour(this.#section, step);
    if (next) await this.#show(next, () => (toEnd ? 1 : 0));
  }

  /** Remembers the text at the start of the page, after a move that the person made. */
  #settle(reason: Reason = 'turn'): void {
    const doc = this.#doc;
    if (!doc) return;
    this.#anchor = this.#visibleStart(doc) ?? this.#start();
    this.#report(reason);
  }

  #visibleStart(doc: Document): Range | null {
    if (!this.#paged) return firstVisible(doc, rect => rect.bottom <= 1);
    const width = this.#geometry?.width ?? 0;
    return firstVisible(doc, this.#isRtl(doc) ? rect => rect.left >= width - 1 : rect => rect.right <= 1);
  }

  #toAnchor(): void {
    const doc = this.#doc;
    const root = doc?.scrollingElement;
    if (!doc || !root) return;
    if (typeof this.#anchor === 'number') {
      if (this.#paged) this.#toPage(Math.floor(this.#anchor * this.#pages));
      else this.#toOffset(root, Math.round(this.#anchor * (root.scrollHeight - root.clientHeight)));
      return;
    }
    const rect = anchorRect(this.#anchor);
    if (rect) this.#toRect(rect);
  }

  #toRect(rect: DOMRect): void {
    const doc = this.#doc;
    const root = doc?.scrollingElement;
    if (!doc || !root || !this.#geometry) return;
    if (!this.#paged) return this.#toOffset(root, Math.max(0, Math.floor(root.scrollTop + rect.top)));
    const { width } = this.#geometry;
    const distance = this.#isRtl(doc) ? width - rect.right - root.scrollLeft : rect.left + root.scrollLeft;
    this.#toPage(Math.floor((distance + 1) / width));
  }

  #toPage(page: number): void {
    const doc = this.#doc;
    const root = doc?.scrollingElement;
    if (!doc || !root || !this.#geometry) return;
    this.#page = Math.min(this.#pages - 1, Math.max(0, page));
    this.#expected = this.#page * this.#geometry.width * (this.#isRtl(doc) ? -1 : 1);
    root.scrollTo({ left: this.#expected, top: 0, behavior: 'instant' });
  }

  #toOffset(root: Element, top: number): void {
    root.scrollTo({ top, behavior: 'instant' });
    this.#expected = root.scrollTop;
  }

  #isRtl(doc: Document): boolean {
    return doc.documentElement.style.direction === 'rtl';
  }

  /** The part of the chapter before what is visible. */
  #start(): number {
    if (this.#paged) return this.#page / this.#pages;
    const root = this.#doc?.scrollingElement;
    return root ? root.scrollTop / Math.max(1, root.scrollHeight - root.clientHeight) : 0;
  }

  /** The read part of the chapter, up to the end of what is visible. */
  #within(): number {
    if (this.#paged) return (this.#page + 1) / this.#pages;
    const root = this.#doc?.scrollingElement;
    if (!root || root.scrollHeight <= root.clientHeight) return 1;
    return Math.min(1, (root.scrollTop + root.clientHeight + 1) / root.scrollHeight);
  }

  #report(reason: Reason): void {
    const doc = this.#doc;
    if (!doc || !this.#section) return;
    const start = typeof this.#anchor === 'number' ? this.#visibleStart(doc) : this.#anchor;
    const entry = start ? this.contents.at(this.#section, doc, start) : null;
    const location: Location = {
      cfi: start ? toCfi(this.#section, start) : '',
      fraction: this.#progress.fraction(this.#section, this.#within()),
      page: start ? this.#pageList.at(this.#section, doc, start) : null,
      chapter: entry?.label?.trim() || null,
      entry,
    };
    this.events.moved(location, reason);
  }

  // Input

  #onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.#note.isOpen) this.#note.close();
      else this.mark('');
    }
    if (event.defaultPrevented || event.metaKey || event.altKey) return;
    const { key, shiftKey, ctrlKey } = event;
    if (ctrlKey) {
      if (key !== 'Home' && key !== 'End') return;
      event.preventDefault();
      const order = this.book.readingOrder;
      const section = key === 'Home' ? order[0] : order.at(-1);
      if (section) void this.#show(section, () => (key === 'Home' ? 0 : 1));
      return;
    }
    const onControl = !!(event.target as Element | null)?.closest?.('a, button, summary, audio, video');
    const move = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (key === ' ' && !onControl) return move(() => void this.#turn(shiftKey ? -1 : 1));
    if (shiftKey) return;
    // A formula that is too wide scrolls sideways, and turns no pages until its end.
    if ((key === 'ArrowLeft' || key === 'ArrowRight') && scrollsSideways(event.target, key === 'ArrowRight' ? 1 : -1)) return;
    if (key === 'PageDown') return move(() => void this.#turn(1));
    if (key === 'PageUp') return move(() => void this.#turn(-1));
    if (this.#paged) {
      const forward = this.#doc && this.#isRtl(this.#doc) ? 'ArrowLeft' : 'ArrowRight';
      if (key === 'ArrowLeft' || key === 'ArrowRight') return move(() => void this.#turn(key === forward ? 1 : -1));
      if (key === 'ArrowDown') return move(() => void this.#turn(1));
      if (key === 'ArrowUp') return move(() => void this.#turn(-1));
      if (key === 'Home' || key === 'End') {
        return move(() => {
          this.#toPage(key === 'Home' ? 0 : this.#pages - 1);
          this.#settle();
        });
      }
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      move(() => void this.#chapter(key === 'ArrowRight' ? 1 : -1));
    }
  }

  /** One turn of the wheel is one page. A touchpad sends a stream of small steps, which counts as one turn. */
  #onWheel(event: WheelEvent): void {
    if (!this.#paged || event.ctrlKey || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const sideways = event.shiftKey ? event.deltaY || event.deltaX : Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0;
    if (sideways && scrollsSideways(event.target, sideways > 0 ? 1 : -1)) return;
    event.preventDefault();
    const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const now = performance.now();
    const sameGesture = now - this.#lastWheel < 80 && now - this.#lastWheelTurn < 500;
    this.#lastWheel = now;
    if (sameGesture || Math.abs(delta) < 4) return;
    this.#lastWheelTurn = now;
    void this.#turn(delta > 0 ? 1 : -1);
  }

  #onScroll(): void {
    const root = this.#doc?.scrollingElement;
    if (!root || this.#busy) return;
    if (this.#paged) {
      if (Math.abs(root.scrollLeft - this.#expected) <= 1 && root.scrollTop === 0) return;
      // The browser scrolled by itself, for example to extend a selection. Go to the nearest whole page.
      this.#toPage(Math.round(Math.abs(root.scrollLeft) / (this.#geometry?.width ?? 1)));
      this.#settle();
      return;
    }
    if (Math.abs(root.scrollTop - this.#expected) <= 1) return;
    this.#expected = -1;
    clearTimeout(this.#scrollTimer);
    const section = this.#section;
    this.#scrollTimer = setTimeout(() => {
      if (section === this.#section && !this.#busy) this.#settle('scroll');
    }, 100);
  }

  /** Tab can lead to a link on another page. */
  #onFocus(event: FocusEvent): void {
    const element = event.target as Element | null;
    const width = this.#geometry?.width ?? 0;
    const rects = [...(element?.getClientRects() ?? [])];
    if (!this.#paged || !rects[0] || rects.some(rect => rect.right > 1 && rect.left < width - 1)) return;
    this.#toRect(rects[0]);
    this.#settle();
  }

  #onClick(event: MouseEvent): void {
    const found = linkAt(event.target);
    if (found) return this.#followLink(event, found.link, found.href);
    if (this.#note.isOpen) return this.#note.close();
    const { side = 0, width = 0 } = this.#geometry ?? {};
    if (event.target !== this.#doc?.documentElement) return;
    if (event.clientX < side) this.#onMargin(-1);
    else if (event.clientX > width - side) this.#onMargin(1);
  }

  /** A click in the left or right margin turns the page. */
  #onMargin(side: 1 | -1): void {
    const doc = this.#doc;
    if (this.#note.isOpen) return this.#note.close();
    if (!this.#paged || !doc || doc.getSelection()?.type === 'Range') return;
    void this.#turn(this.#isRtl(doc) ? (-side as 1 | -1) : side);
  }

  /** The frame never navigates by itself: a link opens outside, shows a note over the page, or shows another place. */
  #followLink(event: MouseEvent, link: Element, href: string): void {
    event.preventDefault();
    if (this.book.epub.isExternal(href)) return this.events.openExternal(href);
    const doc = this.#doc;
    const target = this.#section && this.book.resolve(this.#section, href);
    if (!doc || !target) return;
    const element = target.section === this.#section ? findFragment(doc, target.fragment) : null;
    const kind = target.fragment ? noteReference(link, element) : null;
    if (!kind) return this.#goTo(target);

    void this.#openNote(target, link, kind === 'sure').then(shown => {
      if (!shown) this.#goTo(target);
    });
  }

  /** Opens a note beside its reference, or in the middle when nothing in the chapter leads to it. */
  #openNote(target: Target, link: Element | null, sure: boolean): Promise<boolean> {
    const rect = link ? ([...link.getClientRects()].find(({ width, height }) => width && height) ?? link.getBoundingClientRect()) : null;
    const at = rect
      ? new DOMRect(rect.x + this.element.offsetLeft, rect.y + this.element.offsetTop, rect.width, rect.height)
      : new DOMRect(this.stage.clientWidth / 2, this.stage.clientHeight / 3, 0, 0);
    const label = link?.textContent?.replace(/[[\]()\s]/g, '') || '*';
    this.#reference = (link as HTMLElement | null) ?? undefined;
    return this.#note.open({ target, label, sure, at }, this.appearance);
  }

  #goTo(target: Target): void {
    this.#note.close();
    this.#reference = undefined;
    void this.#show(target.section, doc => {
      const element = findFragment(doc, target.fragment);
      if (!element) return 0;
      const range = doc.createRange();
      range.setStart(element, 0);
      return range;
    });
    this.element.focus();
  }
}
