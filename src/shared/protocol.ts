import type { Appearance } from './appearance';

/** Where the reader is in a book. */
export interface Position {
  /** EPUB CFI of the first visible text. */
  cfi: string;
  /** How much of the book is read, 0 to 1. Used when the CFI no longer fits the book. */
  fraction: number;
}

export interface Progress extends Position {
  /** The page of the printed edition, when the book has a page list. */
  page: string | null;
  /** The entry of the table of contents. */
  chapter: string | null;
}

/** Messages between the extension and the webview. */
export type ToWebview =
  | { type: 'open'; data: Uint8Array; appearance: Appearance }
  | { type: 'unreadable'; reason: string }
  | { type: 'position'; position: Position | null }
  /** `announce` is set when a command changed the text size, so that a screen reader says the new one. */
  | { type: 'appearance'; appearance: Appearance; announce?: boolean }
  | { type: 'showAppearance' }
  | { type: 'toggleContents' }
  | { type: 'showSearch' }
  | { type: 'nextResult' }
  | { type: 'previousResult' };

export type ToExtension =
  | { type: 'ready' }
  | { type: 'openExternal'; url: string }
  /** The book is recognized; the extension answers with its stored position. */
  | { type: 'opened'; key: string; fixedLayout: boolean }
  | { type: 'progress'; key: string; progress: Progress }
  | { type: 'appearance'; appearance: Appearance };

/** Localized strings that the webview needs, passed in the page itself. */
export interface Strings {
  opening: string;
  unreadable: string;
  invalid: string;
  notEpub: string;
  protected: string;
  protectedBy: string;
  appearance: string;
  close: string;
  layout: string;
  pages: string;
  scroll: string;
  columns: string;
  oneColumn: string;
  twoColumns: string;
  width: string;
  palette: string;
  auto: string;
  light: string;
  sepia: string;
  dark: string;
  size: string;
  lineHeight: string;
  font: string;
  devanagari: string;
  system: string;
  override: string;
  overrideHint: string;
  contents: string;
  noContents: string;
  note: string;
  showInBook: string;
  page: string;
  sizeChanged: string;
  em: string;
  percent: string;
  search: string;
  searchBook: string;
  searching: string;
  results: string;
  found: string;
  foundMost: string;
  nothingFound: string;
  resultOf: string;
}
