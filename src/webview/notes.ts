const EPUB_NS = 'http://www.idpf.org/2007/ops';
const NOTE_TYPES = ['footnote', 'endnote', 'rearnote', 'note'];
const NOTE_ROLES = ['doc-footnote', 'doc-endnote'];
/** 12, [12], (a), *, †, iv */
const NOTE_LABEL = /^[[(]?\s*(\d{1,4}|[a-zа-я]|[ivxlc]{1,6}|[*†‡§¶#]{1,4}|[०-९]{1,4})\s*[\])]?[.,]?$/iu;
const ARROWS = /^[\s↩↑↵⏎⤴⮌^\ufe0e\ufe0f\u200d]+$/u;
const BLOCKS = 'li, aside, p, dd, dt, td, div, section, blockquote';
const HEADINGS = 'h1, h2, h3, h4, h5, h6';
/** A longer target is a chapter and not a note. */
const LONGEST_NOTE = 6000;

/** The epub:type values of an element, also in a chapter that was parsed as HTML. */
const types = (element: Element) => (element.getAttributeNS(EPUB_NS, 'type') ?? element.getAttribute('epub:type') ?? '').split(/\s+/);
const roles = (element: Element) => (element.getAttribute('role') ?? '').split(/\s+/);

const isNote = (element: Element) => types(element).some(type => NOTE_TYPES.includes(type)) || roles(element).some(role => NOTE_ROLES.includes(role));
const isBacklink = (link: Element) =>
  types(link).includes('backlink') || types(link).includes('referrer') || roles(link).includes('doc-backlink') || ARROWS.test(link.textContent ?? '');

/** Footnotes that the book gives only for a popup. Like other readers, the main text leaves them out. */
export const isHiddenNote = (element: Element) => element.localName === 'aside' && (types(element).includes('footnote') || roles(element).includes('doc-footnote'));

/**
 * Whether a link leads to a note: "sure" when the book says so, "likely" for a plain superscript number.
 * `target` is the place that it leads to, when that is in the same chapter.
 */
export function noteReference(link: Element, target: Element | null): 'sure' | 'likely' | null {
  if (types(link).includes('noteref') || roles(link).includes('doc-noteref')) return 'sure';
  if (isBacklink(link)) return null;
  const inNote = isInside(link, isNote);
  if (target && !inNote && isInside(target, isNote)) return 'sure';
  if (inNote || !NOTE_LABEL.test(link.textContent?.trim() ?? '') || !isRaised(link) || startsNote(link)) return null;
  return 'likely';
}

function isInside(element: Element, test: (element: Element) => boolean): boolean {
  for (let e: Element | null = element; e; e = e.parentElement) if (test(e)) return true;
  return false;
}

function isRaised(link: Element): boolean {
  if (link.closest('sup') || link.querySelector('sup')) return true;
  const raised = (element: Element | null) => !!element && /^(super|top|text-top|[1-9.][\d.]*(px|%))$/.test(getComputedStyle(element).verticalAlign);
  return raised(link) || raised(link.firstElementChild) || (link.parentElement?.localName === 'span' && raised(link.parentElement));
}

/** The number at the start of a note is often a link back to the text, and looks the same as a reference. */
function startsNote(link: Element): boolean {
  const block = link.closest(BLOCKS);
  if (!block) return false;
  const before = link.ownerDocument.createRange();
  before.setStart(block, 0);
  before.setEndBefore(link);
  return !before.toString().trim() && !!(block.id || link.id || block.querySelector('[id]') || link.closest('sup')?.id);
}

/** The parts of the chapter that make up the note at the target, or null when it does not look like a note. */
export function noteParts(target: Element, sure: boolean): Element[] | null {
  let marked: Element | null = target;
  while (marked && !isNote(marked)) marked = marked.parentElement;
  const block = marked ?? target.closest(BLOCKS) ?? target;
  if (block.localName === 'dt') {
    const parts = [block];
    for (let next = block.nextElementSibling; next?.localName === 'dd'; next = next.nextElementSibling) parts.push(next);
    return parts;
  }
  if (marked || sure) return [block];
  if ((block.textContent?.length ?? 0) > LONGEST_NOTE || block.matches(HEADINGS) || block.querySelector(HEADINGS) || !block.textContent?.trim()) return null;
  return [block];
}

function ordinal(item: Element): number {
  const own = parseInt(item.getAttribute('value') ?? '', 10);
  if (!Number.isNaN(own)) return own;
  let before = item.previousElementSibling;
  while (before && before.localName !== 'li') before = before.previousElementSibling;
  return before ? ordinal(before) + 1 : parseInt(item.parentElement?.getAttribute('start') ?? '1', 10) || 1;
}

/** Leaves only the note in the document, inside its original ancestors, so that the book's styles still match. */
export function isolate(doc: Document, parts: readonly Element[]): void {
  for (const part of parts) {
    part.removeAttribute('data-reader-note');
    // Alone in its list, every item would be number 1.
    if (part.localName === 'li' && part.parentElement?.localName === 'ol') part.setAttribute('value', String(ordinal(part)));
  }
  const keep = new Set<Node>(parts);
  for (const part of parts) for (let e = part.parentElement; e; e = e.parentElement) keep.add(e);
  const prune = (element: Element) => {
    for (const child of [...element.childNodes]) {
      if (!keep.has(child)) child.remove();
      else if (!parts.includes(child as Element)) prune(child as Element);
    }
  };
  if (doc.body) prune(doc.body);
  for (const element of keep) if (element !== doc.documentElement) (element as HTMLElement).style.setProperty('margin-block', '0', 'important');
  // The line above a list of notes parts it from the text, which is not here.
  for (const element of keep) if (!parts.includes(element as Element)) (element as HTMLElement).style.setProperty('border', '0', 'important');
  for (const part of parts) for (const link of part.querySelectorAll('a')) if (isBacklink(link)) link.remove();
}
