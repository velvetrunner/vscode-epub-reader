import type { Strings } from '../shared/protocol';
import { foldQuery } from './fold';
import { MOST_RESULTS, type BookSearch, type Result } from './search';

const TYPING_PAUSE = 300;

/** The search beside the book: a field and a list of the places that it found. */
export class SearchPanel {
  readonly element = document.createElement('section');
  readonly #input = document.createElement('input');
  readonly #count = document.createElement('p');
  readonly #list = document.createElement('div');
  readonly #results: Result[] = [];
  readonly #options: HTMLElement[] = [];
  /** The result that the book shows. */
  #current = -1;
  /** What the list holds. */
  #query = '';
  #running: Promise<void> = Promise.resolve();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly search: BookSearch,
    language: string | null,
    private readonly strings: Strings,
    private readonly events: {
      /** The text that the book marks, or nothing. */
      query(query: string): void;
      /** `leave` moves the focus to the book. */
      show(result: Result, query: string, position: string, leave: boolean): void;
      leave(): void;
      toggled(): void;
      say(text: string): void;
    },
  ) {
    const { element } = this;
    element.className = 'side search';
    element.hidden = true;
    const heading = document.createElement('h2');
    heading.id = 'search-title';
    heading.textContent = strings.search;
    element.setAttribute('role', 'search');
    element.setAttribute('aria-labelledby', heading.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = strings.close;
    close.addEventListener('click', () => this.close());
    const header = document.createElement('header');
    header.append(heading, close);

    this.#input.type = 'search';
    this.#input.setAttribute('aria-label', strings.searchBook);
    this.#input.placeholder = strings.searchBook;
    this.#input.autocomplete = 'off';
    this.#input.spellcheck = false;
    this.#input.addEventListener('input', event => {
      clearTimeout(this.#timer);
      if (!(event as InputEvent).isComposing) this.#timer = setTimeout(() => void this.#start(), TYPING_PAUSE);
    });
    this.#input.addEventListener('compositionend', () => (this.#timer = setTimeout(() => void this.#start(), TYPING_PAUSE)));
    this.#input.addEventListener('keydown', event => this.#onInputKey(event));

    this.#count.className = 'count';
    this.#list.className = 'results';
    this.#list.setAttribute('role', 'listbox');
    this.#list.setAttribute('aria-label', strings.results);
    this.#list.hidden = true;
    if (language) this.#list.lang = language;
    this.#list.addEventListener('keydown', event => this.#onListKey(event));
    this.#list.addEventListener('click', event => {
      const at = this.#options.indexOf((event.target as Element).closest<HTMLElement>('[role=option]') as HTMLElement);
      if (at >= 0) this.#show(at, true);
    });
    element.append(header, this.#input, this.#count, this.#list);
    element.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      this.close();
    });
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** What to search again when the tab is shown again. */
  get query(): string | undefined {
    return this.open ? this.#input.value : undefined;
  }

  /** Opens the panel, with the text that is selected in the book. */
  show(selected = ''): void {
    this.#toggle(true);
    if (selected) this.#input.value = selected;
    this.#input.focus();
    this.#input.select();
    void this.#start();
  }

  /** Brings back the list without a message, and leaves the focus where it is. */
  restore(query: string): void {
    this.#input.value = query;
    this.#toggle(true);
    void this.#start(true);
  }

  close(focus = true): void {
    if (!this.open) return;
    this.#toggle(false);
    clearTimeout(this.#timer);
    this.events.query('');
    if (focus) this.events.leave();
  }

  /** Shows the next or the previous result. After the last one comes the first. */
  async step(by: 1 | -1): Promise<void> {
    if (!this.#input.value.trim()) return this.show();
    // Enter right after the last letter.
    if (this.#input.value !== this.#query) void this.#start();
    if (!this.#results.length) await this.#running;
    const { length } = this.#results;
    if (length) this.#show(this.#current < 0 && by === -1 ? length - 1 : (this.#current + by + length) % length, false);
  }

  #toggle(open: boolean): void {
    if (open === this.open) return;
    this.element.hidden = !open;
    if (open && this.#query) this.events.query(this.#query);
    this.events.toggled();
  }

  #start(quiet = false): Promise<void> {
    clearTimeout(this.#timer);
    if (this.#input.value === this.#query) return this.#running;
    return (this.#running = this.#run(this.#input.value, quiet));
  }

  async #run(query: string, quiet: boolean): Promise<void> {
    this.#query = query;
    this.#results.length = 0;
    this.#options.length = 0;
    this.#current = -1;
    this.#list.replaceChildren();
    this.#list.hidden = true;
    this.#list.scrollTop = 0;
    this.#count.textContent = '';
    this.events.query(query);
    this.events.toggled();
    if (!foldQuery(query)) return this.search.cancel();
    this.#count.textContent = this.strings.searching;
    let chapter: string | null | undefined;
    let group: HTMLElement = this.#list;
    const finished = await this.search.search(query, results => {
      for (const result of results) {
        if (result.chapter !== chapter) {
          chapter = result.chapter;
          group = this.#group(chapter);
          this.#list.append(group);
        }
        const option = this.#option(result);
        if (!this.#options.length) option.tabIndex = 0;
        this.#results.push(result);
        this.#options.push(option);
        group.append(option);
      }
      this.#list.hidden = false;
      this.#showCount(true);
    });
    if (!finished) return;
    const count = this.#showCount(false);
    if (!quiet) this.events.say(count);
  }

  #showCount(searching: boolean): string {
    const { length } = this.#results;
    const template = !length ? this.strings.nothingFound : !searching && length >= MOST_RESULTS ? this.strings.foundMost : this.strings.found;
    const count = template.replace('{0}', String(length));
    this.#count.textContent = this.#current >= 0 ? this.#place() : searching ? `${count}…` : count;
    return count;
  }

  #place(): string {
    return this.strings.resultOf.replace('{0}', String(this.#current + 1)).replace('{1}', String(this.#results.length));
  }

  #group(chapter: string | null): HTMLElement {
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    if (!chapter) return group;
    group.setAttribute('aria-label', chapter);
    const title = document.createElement('div');
    title.className = 'chapter';
    title.setAttribute('aria-hidden', 'true');
    title.textContent = chapter;
    group.append(title);
    return group;
  }

  #option({ before, match, after, language }: Result): HTMLElement {
    const option = document.createElement('div');
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.tabIndex = -1;
    if (language) option.lang = language;
    option.dir = 'auto';
    const mark = document.createElement('mark');
    mark.textContent = match;
    option.append(before, mark, after);
    return option;
  }

  #show(at: number, leave: boolean): void {
    const result = this.#results[at];
    const option = this.#options[at];
    if (!result || !option) return;
    this.#options[this.#current]?.setAttribute('aria-selected', 'false');
    this.#current = at;
    option.setAttribute('aria-selected', 'true');
    this.#makeFocusable(option);
    if (this.open) option.scrollIntoView({ block: 'nearest' });
    this.#count.textContent = this.#place();
    // In a narrow editor the panel lies over the book, so it closes. The matches stay marked.
    const covers = this.open && getComputedStyle(this.element).position === 'absolute';
    if (covers) this.#toggle(false);
    this.events.show(result, this.#query, this.#place(), leave || covers);
  }

  #makeFocusable(option: HTMLElement): void {
    for (const other of this.#list.querySelectorAll<HTMLElement>('[tabindex="0"]')) other.tabIndex = -1;
    option.tabIndex = 0;
  }

  #focus(at: number): void {
    const option = this.#options[Math.min(this.#options.length - 1, at)];
    if (!option) return;
    this.#makeFocusable(option);
    option.focus({ preventScroll: true });
    option.scrollIntoView({ block: 'nearest' });
  }

  #onInputKey(event: KeyboardEvent): void {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter') void this.step(event.shiftKey ? -1 : 1);
    else if (event.key === 'ArrowDown') this.#focus(Math.max(0, this.#current));
    else return;
    event.preventDefault();
  }

  #onListKey(event: KeyboardEvent): void {
    const at = this.#options.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case 'ArrowDown':
        this.#focus(at + 1);
        break;
      case 'ArrowUp':
        if (at) this.#focus(at - 1);
        else this.#input.focus();
        break;
      case 'PageDown':
        this.#focus(at + 10);
        break;
      case 'PageUp':
        this.#focus(Math.max(0, at - 10));
        break;
      case 'Home':
        this.#focus(0);
        break;
      case 'End':
        this.#focus(this.#options.length - 1);
        break;
      case 'Enter':
      case ' ':
        this.#show(at, true);
        break;
      default:
        return;
    }
    event.preventDefault();
  }
}
