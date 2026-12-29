import * as CFI from '../vendor/foliate-js/epubcfi';
import type { Section } from '../vendor/foliate-js/epub';

const VISIBLE_ALONE = new Set(['img', 'svg', 'video', 'audio', 'math', 'hr', 'reader-player', 'reader-film']);

/** The place where the text of an anchor begins on the page. */
export function anchorRect(anchor: Range): DOMRect | null {
  const { startContainer: node, startOffset: offset } = anchor;
  if (node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.CDATA_SECTION_NODE) {
    const element = (node.childNodes[offset] ?? node) as Node;
    if (element.nodeType === Node.ELEMENT_NODE) return firstRect(element as Element);
    return firstRect(rangeOf(element, 0, element.nodeValue?.length ?? 0));
  }
  const length = node.nodeValue?.length ?? 0;
  // A collapsed range has no size, so measure the next letter. A space that ends a line has none, so go on.
  for (let i = Math.min(offset, Math.max(0, length - 1)); i < length; i++) {
    const rect = firstRect(rangeOf(node, i, i + 1));
    if (rect && rect.width > 0) return rect;
  }
  return node.parentElement && firstRect(node.parentElement);
}

function firstRect(of: Range | Element): DOMRect | null {
  const rects = [...of.getClientRects()];
  return rects.find(rect => rect.width > 0 && rect.height > 0) ?? rects[0] ?? null;
}

function rangeOf(node: Node, start: number, end: number): Range {
  const range = (node.ownerDocument as Document).createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return range;
}

/** The first text or picture that is not entirely before the visible part. `isBefore` tells it for a rectangle. */
export function firstVisible(doc: Document, isBefore: (rect: DOMRect) => boolean): Range | null {
  if (!doc.body) return null;
  const hasSize = (rect: DOMRect) => rect.width > 0 || rect.height > 0;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as Element;
      const rects = [...element.getClientRects()].filter(hasSize);
      if (VISIBLE_ALONE.has(element.localName)) return rects.length && !rects.every(isBefore) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      // An element without a size says nothing about its children.
      return rects.some(rect => rect.width > 0 && rect.height > 0) && rects.every(isBefore) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    }
    if (!node.nodeValue?.trim()) return NodeFilter.FILTER_SKIP;
    const rects = [...rangeOf(node, 0, node.nodeValue.length).getClientRects()].filter(hasSize);
    return rects.length && !rects.every(isBefore) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
  const node = walker.nextNode();
  if (!node) return null;
  if (node.nodeType === Node.ELEMENT_NODE) return rangeOf(node, 0, 0);

  // Text flows in one direction, so the first visible letter can be found by halving.
  let low = 0;
  let high = node.nodeValue?.length ?? 0;
  while (low < high) {
    const middle = (low + high) >> 1;
    const rect = firstRect(rangeOf(node, middle, middle + 1));
    if (rect && hasSize(rect) && isBefore(rect)) low = middle + 1;
    else high = middle;
  }
  return rangeOf(node, low, low);
}

export function toCfi(section: Section, anchor: Range): string {
  const start = anchor.cloneRange();
  start.collapse(true);
  return CFI.joinIndir(section.cfi, CFI.fromRange(start));
}

const inner = (cfi: string) => cfi.replace(/^epubcfi\((.*)\)$/, '$1');

/** Which of the chapters a CFI points into. */
export const cfiSection = (cfi: string, sections: Section[]) => sections.find(section => inner(cfi).startsWith(`${inner(section.cfi)}!`));

export function fromCfi(doc: Document, section: Section, cfi: string): Range | null {
  try {
    return CFI.toRange(doc, CFI.parse(`epubcfi(${inner(cfi).slice(inner(section.cfi).length + 1)})`));
  } catch {
    // The book changed since the position was stored.
    return null;
  }
}
