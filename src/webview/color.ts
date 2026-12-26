export type Rgb = readonly [number, number, number];

/** Parses what getComputedStyle returns: rgb(), rgba() or color(srgb …). The fourth value is the opacity. */
export function parseColor(value: string): [number, number, number, number] | null {
  const numbers = value.match(/-?\d*\.?\d+(e-?\d+)?/g)?.map(Number);
  if (!numbers || numbers.length < 3) return null;
  const unit = value.startsWith('color(srgb') ? 255 : value.startsWith('rgb') ? 1 : 0;
  if (!unit) return null;
  const [r = 0, g = 0, b = 0, a = 1] = numbers;
  return [r * unit, g * unit, b * unit, a];
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map(value => {
    const c = Math.min(255, Math.max(0, value)) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const isDark = (color: Rgb) => luminance(color) < 0.18;

export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const mix = (a: Rgb, b: Rgb, amount: number) => a.map((value, i) => value + ((b[i] ?? 0) - value) * amount) as unknown as Rgb;

export const toCss = (color: Rgb) => `rgb(${color.map(value => Math.round(value)).join(', ')})`;

/** The nearest shade of a color that is readable on the background. The hue stays recognizable. */
export function readable(color: Rgb, background: Rgb, ratio = 4.5): Rgb {
  const target: Rgb = isDark(background) ? [255, 255, 255] : [0, 0, 0];
  for (let amount = 0; amount < 1; amount += 0.05) {
    const shade = mix(color, target, amount).map(Math.round) as unknown as Rgb;
    if (contrast(shade, background) >= ratio) return shade;
  }
  // Middle grays: one of the two extremes always passes 4.5.
  return contrast([255, 255, 255], background) > contrast([0, 0, 0], background) ? [255, 255, 255] : [0, 0, 0];
}
