import type { Section, TocItem } from '../vendor/foliate-js/epub';
import type { Book } from './book';

interface Mark<T> {
  readonly value: T;
  readonly index: number;
  readonly fragment: string;
}

/** Places in the book, such as printed pages or entries of the table of contents, in the order of reading. */
export class Marks<T> {
  readonly #marks: Mark<T>[];

  constructor(
    private readonly book: Book,
    entries: Iterable<readonly [href: string | null, value: T]>,
  ) {
    this.#marks = [...entries].flatMap(([href, value]) => {
      const target = href ? book.locate(href) : null;
      return target ? [{ value, index: book.epub.sections.indexOf(target.section), fragment: target.fragment }] : [];
    });
  }

  /** The last mark that is not after the anchor. */
  at(section: Section, doc: Document, anchor: Range): T | null {
    const current = this.book.epub.sections.indexOf(section);
    let found: Mark<T> | null = null;
    for (const mark of this.#marks) {
      if (mark.index > current || (found && mark.index < found.index)) continue;
      if (mark.index === current && mark.fragment) {
        const element = findFragment(doc, mark.fragment);
        if (!element || anchor.comparePoint(element, 0) > 0) continue;
      }
      found = mark;
    }
    return found?.value ?? null;
  }

  /** The marks in a chapter, and the last one before it. */
  around(section: Section): { before: T | null; inside: readonly { value: T; fragment: string }[] } {
    const current = this.book.epub.sections.indexOf(section);
    let before: Mark<T> | null = null;
    for (const mark of this.#marks) if (mark.index < current && mark.index >= (before?.index ?? 0)) before = mark;
    return { before: before?.value ?? null, inside: this.#marks.filter(mark => mark.index === current) };
  }
}

export const findFragment = (doc: Document, fragment: string): Element | null =>
  fragment ? (doc.getElementById(fragment) ?? doc.getElementsByName(fragment)[0] ?? null) : null;

export const flatten = (items: readonly TocItem[] | null | undefined): TocItem[] => (items ?? []).flatMap(item => [item, ...flatten(item.subitems)]);
