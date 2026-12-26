/** Types for the parts of the vendored epubcfi.js that the reader uses. */
export type Parts = unknown[];

export function parse(cfi: string): Parts;
export function fromRange(range: Range): string;
export function toRange(doc: Document, parts: Parts): Range;
export function joinIndir(...cfis: string[]): string;
