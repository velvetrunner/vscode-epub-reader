/** Types for the parts of the vendored epub.js that the reader uses. */
export interface Section {
  id: string;
  linear: string | null;
  size: number;
  cfi: string;
  load(): Promise<string | null>;
  unload(): void;
  createDocument(): Promise<Document>;
}

export class EPUB {
  constructor(loader: {
    loadText(name: string): Promise<string | null>;
    loadBlob(name: string): Promise<Blob | null>;
    getSize(name: string): number;
  });
  init(): Promise<this>;
  readonly transformTarget: EventTarget;
  readonly sections: Section[];
  readonly metadata: { title?: string | Record<string, string>; language?: string | string[]; identifier?: string };
  isExternal(href: string): boolean;
}
