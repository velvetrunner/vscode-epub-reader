import { BLOCK, OBJECT } from './fold';

const BLOCKS = new Set(
  'address article aside blockquote body caption center dd details dialog div dl dt fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol option p pre section summary table tbody td tfoot th thead tr ul'.split(' '),
);
/** Nobody reads these as part of the text. */
const SKIPPED = new Set('audio canvas iframe noscript object rp rt script style svg template title video'.split(' '));

interface Piece {
  readonly node: Text;
  readonly start: number;
}

/** The text of a chapter as one string, with the way back to its place in the document. */
export class ChapterText {
  readonly text: string;
  /** Where each element with an id or a name begins. */
  readonly anchors = new Map<string, number>();
  /** The footnotes that the main text leaves out. */
  readonly notes: { readonly id: string; readonly start: number; readonly end: number }[] = [];
  /** The parts that name their language, inner ones first. */
  readonly languages: { readonly language: string; readonly start: number; readonly end: number }[] = [];
  readonly #pieces: Piece[] = [];

  constructor(private readonly doc: Document) {
    const parts: string[] = [];
    let length = 0;
    const add = (part: string) => {
      parts.push(part);
      length += part.length;
    };
    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        this.#pieces.push({ node: node as Text, start: length });
        return add(node.nodeValue ?? '');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      const name = element.localName;
      const start = length;
      for (const anchor of [element.id, element.getAttribute('name')]) if (anchor && !this.anchors.has(anchor)) this.anchors.set(anchor, start);
      if (SKIPPED.has(name) || element.hasAttribute('hidden')) return;
      if (name === 'math') return add(OBJECT);
      if (name === 'br') return add(' ');
      const note = element.hasAttribute('data-reader-note');
      // Without an id nothing leads to the note, so it cannot be shown.
      if (note && !element.id) return;
      const block = BLOCKS.has(name);
      if (block) add(BLOCK);
      for (const child of element.childNodes) visit(child);
      if (block) add(BLOCK);
      const language = element.getAttribute('lang') || element.getAttribute('xml:lang');
      if (language) this.languages.push({ language, start, end: length });
      if (note) this.notes.push({ id: element.id, start, end: length });
    };
    if (doc.body) visit(doc.body);
    this.text = parts.join('');
  }

  range(start: number, end: number): Range | null {
    const from = this.#at(start, false);
    const to = this.#at(end, true);
    if (!from || !to) return null;
    const range = this.doc.createRange();
    range.setStart(from.node, start - from.start);
    range.setEnd(to.node, end - to.start);
    return range;
  }

  /** The text node with this place. A place between two nodes belongs to the first for an end, and to the second for a start. */
  #at(offset: number, isEnd: boolean): Piece | null {
    let low = 0;
    let high = this.#pieces.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const { start } = this.#pieces[middle] as Piece;
      if (isEnd ? start < offset : start <= offset) low = middle + 1;
      else high = middle;
    }
    const piece = this.#pieces[low - 1];
    return piece && offset - piece.start <= piece.node.length ? piece : null;
  }
}
