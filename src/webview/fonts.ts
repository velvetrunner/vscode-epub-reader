import type { Appearance } from '../shared/appearance';

interface Face {
  readonly family: string;
  readonly file: string;
  readonly style: 'normal' | 'italic';
  readonly weight: string;
  readonly range?: string;
}

const pair = (family: string, file: string, weight: string): Face[] => [
  { family, file: `${file}.woff2`, style: 'normal', weight },
  { family, file: `${file}-Italic.woff2`, style: 'italic', weight },
];

/** The family names are ours, so they never collide with a font that a book embeds under the same name. */
const FACES: Record<Appearance['font'] | 'tiro' | 'math', Face[]> = {
  serif: pair('Reader Serif', 'SourceSerif4', '200 900'),
  sans: pair('Reader Sans', 'SourceSans3', '200 900'),
  humanist: pair('Reader Humanist', 'Ysabeau', '1 1000'),
  tiro: [
    {
      family: 'Reader Devanagari',
      file: 'TiroDevanagariSanskrit.woff2',
      style: 'normal',
      weight: '400',
      // Devanagari, its extensions, Vedic marks and the joiners. Latin stays in the text font.
      range: 'U+0900-097F, U+1CD0-1CFF, U+200C-200D, U+25CC, U+A830-A839, U+A8E0-A8FF',
    },
  ],
  math: [{ family: 'Reader Math', file: 'STIXTwoMath.woff2', style: 'normal', weight: '400' }],
};

const GENERIC = { serif: 'serif', sans: 'sans-serif', humanist: 'sans-serif' } as const;

/** The font list for the reader's own typography. */
export function fontFamily({ font, devanagari }: Appearance): string {
  return [...textFamilies({ font, devanagari }), GENERIC[font]].join(', ');
}

/** The font list for words inside formulas: signs that the text font lacks come from the font for formulas. */
export function mathTextFamily({ font, devanagari }: Appearance): string {
  return [...textFamilies({ font, devanagari }), '"Reader Math"', GENERIC[font]].join(', ');
}

function textFamilies({ font, devanagari }: Pick<Appearance, 'font' | 'devanagari'>): string[] {
  const families = FACES[font].slice(0, 1).map(face => `"${face.family}"`);
  if (devanagari === 'tiro') families.unshift('"Reader Devanagari"');
  return families;
}

const loaded = new Map<string, Promise<string>>();

/**
 * The @font-face rules for the chosen fonts. The files are read by the page and given to the book as blob:
 * URLs, because a frame with a blob: address cannot count on VS Code's resource server.
 */
export async function fontFaces(base: string, { font, devanagari }: Appearance, math: boolean): Promise<string> {
  const faces = [...FACES[font], ...(devanagari === 'tiro' ? FACES.tiro : []), ...(math ? FACES.math : [])];
  const rules = await Promise.all(
    faces.map(async face => {
      const url = await load(base, face.file).catch(() => null);
      if (!url) return '';
      return `@font-face { font-family: "${face.family}"; src: url("${url}") format("woff2"); font-style: ${face.style}; font-weight: ${face.weight}; ${face.range ? `unicode-range: ${face.range};` : ''} }`;
    }),
  );
  return rules.join('\n');
}

function load(base: string, file: string): Promise<string> {
  let url = loaded.get(file);
  if (!url) {
    url = fetch(`${base}/${file}`).then(async response => {
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      return URL.createObjectURL(await response.blob());
    });
    loaded.set(file, url);
    url.catch(() => loaded.delete(file));
  }
  return url;
}
