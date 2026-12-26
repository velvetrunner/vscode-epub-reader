export const FLOWS = ['pages', 'scroll'] as const;
export const PALETTES = ['auto', 'light', 'sepia', 'dark'] as const;
export const FONTS = ['serif', 'sans', 'humanist'] as const;
export const DEVANAGARI = ['system', 'tiro'] as const;

export interface Range {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** Text size and line height are percentages, the column width is in ems of the reading text. */
export const RANGES = {
  size: { min: 70, max: 250, step: 10 },
  lineHeight: { min: 120, max: 220, step: 10 },
  width: { min: 20, max: 60, step: 2 },
} as const satisfies Record<string, Range>;

/** How books look. The extension keeps one appearance for all books. */
export interface Appearance {
  flow: (typeof FLOWS)[number];
  columns: 1 | 2;
  palette: (typeof PALETTES)[number];
  font: (typeof FONTS)[number];
  devanagari: (typeof DEVANAGARI)[number];
  size: number;
  lineHeight: number;
  width: number;
  /** Use the reader's fonts and line height even where the book sets its own. */
  override: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
  flow: 'pages',
  columns: 2,
  palette: 'auto',
  font: 'serif',
  devanagari: 'system',
  size: 110,
  lineHeight: 150,
  width: 34,
  override: false,
};

/** Stored settings can come from another version of the extension, so every value is checked. */
export function readAppearance(stored: unknown): Appearance {
  const from = (typeof stored === 'object' && stored ? stored : {}) as Record<string, unknown>;
  const base = DEFAULT_APPEARANCE;
  const one = <T>(key: string, options: readonly T[], fallback: T): T => (options.includes(from[key] as T) ? (from[key] as T) : fallback);
  const number = (key: keyof typeof RANGES): number => {
    const value = from[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return base[key];
    return Math.min(RANGES[key].max, Math.max(RANGES[key].min, value));
  };
  return {
    flow: one('flow', FLOWS, base.flow),
    columns: one('columns', [1, 2] as const, base.columns),
    palette: one('palette', PALETTES, base.palette),
    font: one('font', FONTS, base.font),
    devanagari: one('devanagari', DEVANAGARI, base.devanagari),
    size: number('size'),
    lineHeight: number('lineHeight'),
    width: number('width'),
    override: one('override', [true, false], base.override),
  };
}
