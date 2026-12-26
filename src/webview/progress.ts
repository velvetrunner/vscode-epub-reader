import type { Section } from '../vendor/foliate-js/epub';
import type { Book } from './book';

/** Turns a place in a chapter into a part of the whole book, and back. */
export class BookProgress {
  readonly #starts = new Map<Section, number>();
  readonly #total: number;

  constructor(private readonly book: Book) {
    let total = 0;
    for (const section of book.readingOrder) {
      this.#starts.set(section, total);
      total += this.#size(section);
    }
    this.#total = total;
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

  #size(section: Section): number {
    return Math.max(1, section.size);
  }
}
