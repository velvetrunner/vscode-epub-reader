import { BlobReader, BlobWriter, TextWriter, ZipReader, configure, type FileEntry } from '@zip.js/zip.js';
import { EPUB, type Section } from '../vendor/foliate-js/epub';
import { sanitizeMarkup } from './sanitize';

configure({ useWebWorkers: false });

const MARKUP = /^(application\/xhtml\+xml|text\/html|image\/svg\+xml)$/;

export interface Book {
  readonly title: string;
  readonly epub: EPUB;
  firstSection(): Section;
}

export async function openBook(data: Uint8Array): Promise<Book> {
  const zip = new ZipReader(new BlobReader(new Blob([data as Uint8Array<ArrayBuffer>])));
  const entries = new Map<string, FileEntry>();
  for (const entry of await zip.getEntries()) if (!entry.directory) entries.set(entry.filename, entry);

  const epub = new EPUB({
    loadText: async name => (await entries.get(name)?.getData(new TextWriter())) ?? null,
    loadBlob: async name => (await entries.get(name)?.getData(new BlobWriter())) ?? null,
    getSize: name => entries.get(name)?.uncompressedSize ?? 0,
  });
  await epub.init();

  epub.transformTarget.addEventListener('load', event => {
    const { detail } = event as CustomEvent<{ isScript: boolean; allow: boolean }>;
    if (detail.isScript) detail.allow = false;
  });
  epub.transformTarget.addEventListener('data', event => {
    const { detail } = event as CustomEvent<{ data: unknown; type: string }>;
    if (MARKUP.test(detail.type)) detail.data = Promise.resolve(detail.data).then(data => sanitizeMarkup(data, detail.type));
  });

  return {
    title: localized(epub.metadata.title) || 'EPUB',
    epub,
    firstSection() {
      const section = epub.sections.find(s => s.linear !== 'no') ?? epub.sections[0];
      if (!section) throw new Error('the book has no chapters');
      return section;
    },
  };
}

/** foliate-js gives a string, or a map from language to string. */
function localized(value: string | Record<string, string> | undefined): string {
  if (!value) return '';
  return typeof value === 'string' ? value : (Object.values(value)[0] ?? '');
}
