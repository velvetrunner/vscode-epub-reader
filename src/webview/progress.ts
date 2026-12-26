import type { Section } from '../vendor/foliate-js/epub';
import type { TocItem } from '../vendor/foliate-js/epub';
import type { Book } from './book';

interface PrintPage {
  readonly label: string;
  readonly section: Section;
  readonly fragment: string;
}

/** Turns a place in a chapter into a part of the whole book and a page of the printed edition. */
export class BookProgress {
  readonly #starts = new Map<Section, number>();
  readonly #total: number;
  readonly #pages: PrintPage[];

  constructor(private readonly book: Book) {
    let total = 0;
    for (const section of book.readingOrder) {
      this.#starts.set(section, total);
      total += this.#size(section);
    }
    this.#total = total;
    const flatten = (items: TocItem[]): TocItem[] => items.flatMap(item => [item, ...flatten(item.subitems ?? [])]);
    this.#pages = flatten(book.epub.pageList ?? []).flatMap(({ label, href }) => {
      const target = href && label ? book.locate(href) : null;
      return target ? [{ label: label.trim(), ...target }] : [];
    });
  }

  /** `within` is the read part of the chapter, 0 to 1. A chapter outside the reading order has the progress of the one before it. */
  fraction(section: Section, within: number): number {
    const start = this.#starts.get(section);
    if (start !== undefined) return (start + this.#size(section) * within) / this.#total;
    const before = this.book.neighbour(section, -1);
    return before ? this.fraction(before, 1) : 0;
  }

  /** The reverse of `fraction`. */
  place(fraction: number): { section: Section; within: number } {
    const target = Math.min(1, Math.max(0, fraction)) * this.#total;
    let found: [Section, number] = [this.book.firstSection(), 0];
    for (const entry of this.#starts) if (entry[1] <= target) found = entry;
    return { section: found[0], within: (target - found[1]) / this.#size(found[0]) };
  }

  /** The printed page at the anchor: the last page mark that is not after it. */
  page(section: Section, doc: Document, anchor: Range): string | null {
    const { sections } = this.book.epub;
    const current = sections.indexOf(section);
    let label: string | null = null;
    for (const page of this.#pages) {
      const index = sections.indexOf(page.section);
      if (index > current) continue;
      if (index === current && page.fragment) {
        const mark = doc.getElementById(page.fragment) ?? doc.getElementsByName(page.fragment)[0];
        if (!mark || anchor.comparePoint(mark, 0) > 0) continue;
      }
      label = page.label;
    }
    return label;
  }

  #size(section: Section): number {
    return Math.max(1, section.size);
  }
}
