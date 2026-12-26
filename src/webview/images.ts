import { isDark } from './color';

export const LINE_ART = 'data-reader-line-art';
const SIZE = 48;
const checked = new WeakSet<HTMLImageElement>();

/**
 * Finds the pictures that are black lines on a transparent background, as formulas and diagrams often are. They
 * would vanish on a dark page, so the styles invert them there.
 */
export function markLineArt(doc: Document): void {
  for (const image of doc.querySelectorAll('img')) {
    if (checked.has(image)) continue;
    checked.add(image);
    const check = () => image.toggleAttribute(LINE_ART, isLineArt(image));
    if (image.complete) check();
    else image.addEventListener('load', check, { once: true });
  }
}

function isLineArt(image: HTMLImageElement): boolean {
  if (!image.naturalWidth || !image.naturalHeight) return false;
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  try {
    context.drawImage(image, 0, 0, SIZE, SIZE);
    const { data } = context.getImageData(0, 0, SIZE, SIZE);
    let clear = 0;
    let drawn = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r = 0, g = 0, b = 0, alpha = 0] = data.subarray(i, i + 4);
      if (alpha < 24) clear++;
      else if (Math.max(r, g, b) - Math.min(r, g, b) > 40 || !isDark([r, g, b])) return false;
      else drawn++;
    }
    return drawn > 0 && clear > SIZE * SIZE * 0.2;
  } catch {
    return false;
  }
}
