import type { Section } from '../vendor/foliate-js/epub';
import type { Book } from './book';
import { ChapterText } from './bookText';
import { BLOCK, find, fold, foldQuery, OBJECT, type Folded } from './fold';
import type { Marks } from './marks';

/** More results than this help nobody, and the list would get slow. */
export const MOST_RESULTS = 1000;
const BEFORE = 40;
const AFTER = 90;

export interface Result {
  readonly section: Section;
  /** Which match in the chapter this is. The shown chapter has the same text, so it counts the same. */
  readonly ordinal: number;
  readonly before: string;
  readonly match: string;
  readonly after: string;
  /** The entry of the table of contents. */
  readonly chapter: string | null;
  /** The id of the hidden footnote with the match. */
  readonly note: string | null;
  /** The language that the book gives for this place. */
  readonly language: string | null;
}

interface Chapter {
  readonly folded: Folded;
  readonly notes: ChapterText['notes'];
  readonly languages: ChapterText['languages'];
  /** Where the entries of the table of contents begin. */
  readonly labels: { readonly label: string | null; readonly start: number }[];
}

/** Searches the whole book. The text of each chapter is prepared at the first search and kept. */
export class BookSearch {
  readonly #chapters = new Map<Section, Promise<Chapter | null>>();
  #run = 0;

  constructor(
    private readonly book: Book,
    private readonly contents: Marks<{ label: string | null }>,
  ) {}

  /**
   * Gives the results chapter by chapter, while the search goes on. Resolves to true at the end, and to false when a
   * newer search took its place.
   */
  async search(query: string, found: (results: Result[]) => void): Promise<boolean> {
    const run = ++this.#run;
    const wanted = foldQuery(query);
    let total = 0;
    if (!wanted) return true;
    let pause = performance.now();
    for (const section of this.book.readingOrder) {
      const chapter = await this.#chapter(section);
      if (run !== this.#run) return false;
      if (chapter) {
        const results = this.#results(section, chapter, wanted, MOST_RESULTS - total);
        total += results.length;
        if (results.length) found(results);
        if (total >= MOST_RESULTS) return true;
      }
      if (performance.now() - pause > 30) {
        // Let the page answer the keys.
        await new Promise(resolve => setTimeout(resolve));
        if (run !== this.#run) return false;
        pause = performance.now();
      }
    }
    return true;
  }

  cancel(): void {
    this.#run++;
  }

  #results(section: Section, { folded, notes, languages, labels }: Chapter, query: string, most: number): Result[] {
    const { original } = folded;
    const results: Result[] = [];
    let label = 0;
    for (const { start, end } of find(folded, query)) {
      if (results.length >= most) break;
      while (label + 1 < labels.length && (labels[label + 1]?.start ?? 0) <= start) label++;
      results.push({
        section,
        ordinal: results.length,
        ...excerpt(original, start, end),
        chapter: labels[label]?.label ?? null,
        note: notes.find(note => note.start <= start && end <= note.end)?.id ?? null,
        language: languages.find(part => part.start <= start && end <= part.end)?.language ?? null,
      });
    }
    return results;
  }

  #chapter(section: Section): Promise<Chapter | null> {
    let chapter = this.#chapters.get(section);
    if (!chapter) {
      chapter = this.#read(section).catch(error => {
        console.warn(`the chapter ${section.id} cannot be searched`, error);
        return null;
      });
      this.#chapters.set(section, chapter);
    }
    return chapter;
  }

  async #read(section: Section): Promise<Chapter | null> {
    const doc = await this.book.document(section);
    if (!doc?.body) return null;
    const chapter = new ChapterText(doc);
    const { before, inside } = this.contents.around(section);
    const labels = [
      { label: before?.label?.trim() || null, start: 0 },
      ...inside.map(({ value, fragment }) => ({ label: value.label?.trim() || null, start: chapter.anchors.get(fragment) ?? 0 })),
    ].sort((a, b) => a.start - b.start);
    return { folded: fold(chapter.text), notes: chapter.notes, languages: chapter.languages, labels };
  }
}

/** The text around a match, from whole words of the same paragraph. */
function excerpt(text: string, start: number, end: number): { before: string; match: string; after: string } {
  const clean = (part: string) => part.replaceAll(OBJECT, '…').replace(/\s+/g, ' ');
  let before = text.slice(Math.max(0, start - BEFORE), start);
  const paragraph = before.lastIndexOf(BLOCK);
  if (paragraph >= 0) before = before.slice(paragraph + 1);
  else if (start > BEFORE) before = `…${before.replace(/^\S*\s/, '')}`;
  let after = text.slice(end, end + AFTER);
  const next = after.indexOf(BLOCK);
  if (next >= 0) after = after.slice(0, next);
  else if (end + AFTER < text.length) after = `${after.replace(/\s\S*$/, '')}…`;
  return { before: clean(before).trimStart(), match: clean(text.slice(start, end)), after: clean(after).trimEnd() };
}
