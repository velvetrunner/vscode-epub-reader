/**
 * Compares text the way a reader does. Letters match in either case, and signs that change nothing in the word are
 * ignored: joiners, soft hyphens and Vedic accents. A match never starts or ends inside a letter with its marks
 * or, in Indic scripts, inside an akshara: क finds neither कि nor क्ष, and и does not find й.
 */

/** Stands between paragraphs, so that no match runs from one into the next. */
export const BLOCK = '\u2029';
/** Stands for a formula. */
export const OBJECT = '\uFFFC';

const IGNORED = /[\u00AD\u200B-\u200D\u2060\uFEFF]|[\u0951-\u0954\uA8E0-\uA8F1]|(?=\p{Mn})[\u1CD0-\u1CFF]/u;
const MARK_OR_IGNORED = /\p{M}|[\u00AD\u200B-\u200D\u2060\uFEFF]/u;
const NEEDS_CARE = /[\u00AD\u0300-\uFFFF]/;

/** Signs that join the next consonant to the akshara, in the scripts where they normally do. */
const JOINERS = new Set([
  ...'\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0C4D\u0CCD\u0D4D\u17D2\u1039\u1B44\uA9C0',
  ...'\u{11046}\u{110B9}\u{11133}\u{111C0}\u{11235}\u{1134D}\u{11442}\u{114C2}\u{115BF}\u{1163F}\u{116B6}',
]);
/** In Tamil the pulli usually shows, and only these are one akshara: க்ஷ, ஸ்ர, ஶ்ர. */
const TAMIL_JOINED = /(க\u0BCD\u200D?ஷ|[ஸஶ]\u0BCD\u200D?ர)$/;
const SINHALA_JOINED = /\u0DCA\u200D$/;

/** Candrabindu, anusvara and visarga: a word is found also when it has one of them at the end, as रामः for राम. */
const FINALS = /[\u0900-\u0903\u0981-\u0983\u0A01-\u0A03\u0A81-\u0A83\u0B01-\u0B03\u0B82\u0C00-\u0C04\u0C80-\u0C83\u0D00-\u0D03\u0D81-\u0D83\u{11300}-\u{11303}]/u;

const SAME: Record<string, string> = { '\u2018': "'", '\u2019': "'", '\u02BC': "'", '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u2010': '-', '\u2011': '-', ς: 'σ' };

export interface Folded {
  readonly original: string;
  readonly text: string;
  /** For each unit of `text`, where its letter starts in the original. One more entry holds the end. */
  readonly starts: Uint32Array;
}

export interface Match {
  readonly start: number;
  readonly end: number;
}

export function fold(original: string): Folded {
  let text = '';
  let starts = new Uint32Array(original.length + 1);
  const push = (value: string, start: number) => {
    if (text.length + value.length + 1 > starts.length) {
      const larger = new Uint32Array(starts.length * 2 + value.length + 1);
      larger.set(starts);
      starts = larger;
    }
    starts.fill(start, text.length, text.length + value.length);
    text += value;
  };

  let at = 0;
  while (at < original.length) {
    const start = at;
    const char = String.fromCodePoint(original.codePointAt(at) as number);
    at += char.length;
    if (/\s/.test(char) && char !== '\uFEFF') {
      while (at < original.length && /\s/.test(original[at] as string)) at++;
      push(original.slice(start, at).includes(BLOCK) ? '\n' : ' ', start);
      continue;
    }
    let letter = char;
    if (at < original.length && NEEDS_CARE.test(original[at] as string)) {
      while (at < original.length) {
        const next = String.fromCodePoint(original.codePointAt(at) as number);
        if (!MARK_OR_IGNORED.test(next)) break;
        letter += next;
        at += next.length;
      }
    }
    if (NEEDS_CARE.test(letter)) letter = [...letter].filter(part => !IGNORED.test(part)).join('').normalize('NFC');
    letter = letter.toLowerCase();
    push(SAME[letter] ?? letter, start);
  }
  starts[text.length] = original.length;
  return { original, text, starts: starts.subarray(0, text.length + 1) };
}

/** Every match of a folded query, in order. Matches do not overlap. */
export function* find(where: Folded, query: string): Generator<Match> {
  const { text, starts, original } = where;
  if (!query) return;
  for (let at = text.indexOf(query); at >= 0; ) {
    let end = at + query.length;
    while (end < text.length && starts[end] === starts[end - 1] && FINALS.test(text[end] as string)) end++;
    if (isStart(starts, at) && isStart(starts, end) && isBoundary(original, starts[at] as number) && isBoundary(original, starts[end] as number)) {
      yield { start: starts[at] as number, end: starts[end] as number };
      at = text.indexOf(query, end);
    } else {
      at = text.indexOf(query, at + 1);
    }
  }
}

/** The query as the text is compared. Spaces around it do not count. */
export const foldQuery = (query: string): string => fold(query.normalize('NFC').trim()).text;

/** Whether a new letter begins at this unit of the folded text. */
const isStart = (starts: Uint32Array, at: number) => at === 0 || starts[at] !== starts[at - 1];

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const PLAIN = /^[\u0000-\u02FF\u0370-\u0482\u048A-\u052F\u1E00-\u1FFF\u2010-\u2027]{2}$/;
const WINDOW = 48;

function isBoundary(text: string, at: number): boolean {
  if (at <= 0 || at >= text.length || PLAIN.test(text.slice(at - 1, at + 1))) return true;
  const from = Math.max(0, at - WINDOW);
  const before = text.slice(from, at);
  // Intl.Segmenter splits the conjuncts of several scripts, and all of them at a zero-width non-joiner.
  if (/^\p{L}/u.test(text.slice(at, at + 2))) {
    const visible = [...before].filter(char => !IGNORED.test(char));
    if (JOINERS.has(visible.at(-1) ?? '')) return false;
    if (SINHALA_JOINED.test(before) || TAMIL_JOINED.test(before + text[at])) return false;
  }
  return segmenter.segment(text.slice(from, at + WINDOW)).containing(at - from)?.index === at - from;
}
