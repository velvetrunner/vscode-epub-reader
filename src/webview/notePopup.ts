import type { Appearance } from '../shared/appearance';
import type { Strings } from '../shared/protocol';
import type { Section } from '../vendor/foliate-js/epub';
import type { Book, Target } from './book';
import { BookStyle } from './bookStyle';
import { offerCopy } from './contextMenu';
import { forwardKeys } from './keys';
import { clickWithEnter, linkAt } from './links';
import { findFragment } from './marks';
import { isHiddenNote, isolate, noteParts } from './notes';
import { currentPalette } from './palette';
import { SANDBOX } from './sandbox';

const MARGIN = 12;

export interface NoteRequest {
  readonly target: Target;
  /** The text of the reference, for example "40". */
  readonly label: string;
  /** The book itself says that the target is a note. */
  readonly sure: boolean;
  /** Where the reference is, relative to the stage. */
  readonly at: DOMRect;
}

/** What to say of a note. A formula can also hold its TeX source, which nobody sees. */
function plainText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('annotation, annotation-xml')) hidden.remove();
  return copy.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Shows a note over the page. The note stays in an isolated frame, with the styles of the book. */
export class NotePopup {
  readonly #element = document.createElement('div');
  #frame: HTMLIFrameElement | undefined;
  #section: Section | undefined;
  #request = 0;
  #release: (() => void) | undefined;

  constructor(
    private readonly stage: HTMLElement,
    private readonly book: Book,
    private readonly fonts: string,
    private readonly strings: Strings,
    private readonly events: {
      opened(text: string, language: string | null): void;
      closed(): void;
      /** A link in the note, or the button that shows the note in its place. */
      follow(target: Target): void;
      openExternal(url: string): void;
      /** Makes the players in the note work. Returns a function to call when the note is closed. */
      adopt(doc: Document, section: Section): () => void;
    },
  ) {
    this.#element.className = 'note';
    this.#element.hidden = true;
    this.#element.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.close();
    });
    stage.append(this.#element);
  }

  get isOpen(): boolean {
    return !this.#element.hidden;
  }

  /** The document of the open note. */
  get document(): Document | null {
    return this.#frame?.contentDocument ?? null;
  }

  /** Resolves to false when the target does not look like a note, so the link has to be followed. */
  async open({ target, label, sure, at }: NoteRequest, appearance: Appearance): Promise<boolean> {
    this.#clear();
    const request = this.#request;
    const { section } = target;
    const url = await section.load();
    if (!url) return false;
    if (request !== this.#request) {
      section.unload();
      return true;
    }
    this.#section = section;
    const frame = (this.#frame = document.createElement('iframe'));
    frame.setAttribute('sandbox', SANDBOX);
    frame.title = this.strings.note.replace('{0}', label);
    this.#element.replaceChildren(frame);
    this.#element.classList.add('loading');
    this.#element.hidden = false;
    const width = Math.min(560, this.stage.clientWidth - 2 * MARGIN);
    this.#element.style.width = `${width}px`;
    await new Promise<void>(resolve => {
      frame.addEventListener('load', () => resolve(), { once: true });
      frame.src = url;
    });
    if (request !== this.#request) return true;

    const doc = frame.contentDocument;
    const element = doc && findFragment(doc, target.fragment);
    const parts = element && noteParts(element, sure);
    if (!doc || !parts?.[0]) {
      this.#clear();
      return false;
    }
    const hidden = isHiddenNote(parts[0]);
    isolate(doc, parts);
    this.#release = this.events.adopt(doc, section);
    const page = { flow: 'scroll', columnWidth: width, gap: 0, side: 16, edge: 12, width, height: this.stage.clientHeight } as const;
    const style = new BookStyle(this.book, doc, this.fonts);
    await style.prepare(appearance, () => style.apply(appearance, page));
    if (request !== this.#request) return true;
    style.applyColors(appearance, page);
    this.#listen(doc, section);
    offerCopy(doc, frame);

    this.#element.append(this.#buttons(hidden ? null : target));
    this.#element.style.backgroundColor = `rgb(${currentPalette(appearance.palette).background.join(' ')})`;
    this.#element.style.color = `rgb(${currentPalette(appearance.palette).text.join(' ')})`;
    frame.style.height = `${Math.min(Math.ceil(doc.body.getBoundingClientRect().height), this.stage.clientHeight * 0.45)}px`;
    this.#place(at);
    this.#element.classList.remove('loading');
    frame.focus();
    const language = parts[0].closest('[lang]')?.getAttribute('lang') ?? null;
    this.events.opened(`${frame.title}. ${parts.map(plainText).join(' ')}`, language);
    return true;
  }

  close(): void {
    if (!this.isOpen) return;
    this.#clear();
    this.events.closed();
  }

  #clear(): void {
    this.#request++;
    this.#element.hidden = true;
    this.#element.replaceChildren();
    this.#release?.();
    this.#release = undefined;
    this.#section?.unload();
    this.#section = undefined;
    this.#frame = undefined;
  }

  /** Below the reference, or above it when there is more room. */
  #place(at: DOMRect): void {
    const { stage } = this;
    const { offsetWidth: width, offsetHeight: height } = this.#element;
    const left = Math.min(stage.clientWidth - width - MARGIN, Math.max(MARGIN, at.left + at.width / 2 - width / 2));
    const below = at.bottom + 8;
    const top = below + height <= stage.clientHeight - MARGIN ? below : at.top - 8 - height;
    this.#element.style.left = `${left}px`;
    this.#element.style.top = `${Math.max(MARGIN, Math.min(top, stage.clientHeight - height - MARGIN))}px`;
  }

  #buttons(target: Target | null): HTMLElement {
    const row = document.createElement('div');
    row.className = 'buttons';
    const button = (text: string, action: () => void) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = text;
      element.addEventListener('click', action);
      row.append(element);
    };
    if (target) button(this.strings.showInBook, () => this.#follow(target));
    button(this.strings.close, () => this.close());
    return row;
  }

  #follow(target: Target): void {
    this.close();
    this.events.follow(target);
  }

  #listen(doc: Document, section: Section): void {
    doc.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.close();
    });
    doc.addEventListener('keydown', clickWithEnter);
    forwardKeys(doc, window);
    doc.addEventListener('click', event => {
      const href = linkAt(event.target)?.href;
      if (!href) return;
      event.preventDefault();
      if (this.book.epub.isExternal(href)) return this.events.openExternal(href);
      const target = this.book.resolve(section, href);
      if (target) this.#follow(target);
    });
  }
}
