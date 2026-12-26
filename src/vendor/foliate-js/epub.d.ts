/** Types for the parts of the vendored epub.js that the reader uses. */
export interface Section {
  id: string;
  linear: string | null;
  size: number;
  cfi: string;
  load(): Promise<string | null>;
  unload(): void;
  resolveHref(href: string): string;
  createDocument(): Promise<Document>;
}

export interface TocItem {
  label: string | null;
  href: string | null;
  subitems?: TocItem[] | null;
}

export class EPUB {
  constructor(loader: {
    loadText(name: string): Promise<string | null>;
    loadBlob(name: string): Promise<Blob | null>;
    getSize(name: string): number;
  });
  init(): Promise<this>;
  readonly transformTarget: EventTarget;
  readonly resources: { manifest: { id: string; href: string; mediaType: string | null }[] };
  readonly toc?: TocItem[] | null;
  readonly pageList?: TocItem[] | null;
  readonly sections: Section[];
  readonly metadata: { title?: string | Record<string, string>; language?: string | string[]; identifier?: string | { scheme: string; value: string } };
  readonly rendition: { layout?: string };
  isExternal(href: string): boolean;
}
