import { EPUB, type Section } from '../vendor/foliate-js/epub';
import { Archive, decodePath } from './archive';
import { adaptCss } from './bookCss';
import { bookLanguage, ensureLanguage } from './language';
import { prepareMath } from './math';
import { isHiddenNote } from './notes';
import { protectionName, readEncryption } from './protection';
import { sanitizeDocument } from './sanitize';
import { convertTex } from './tex';

export type BookErrorCode = 'notEpub' | 'protected' | 'invalid';

export class BookError extends Error {
  constructor(
    readonly code: BookErrorCode,
    readonly detail = '',
  ) {
    super(`${code}: ${detail}`);
  }
}

export interface Target {
  readonly section: Section;
  readonly fragment: string;
}

const XHTML = 'application/xhtml+xml';
const MARKUP = new Set([XHTML, 'text/html', 'image/svg+xml']);
/** Types that EPUB 2 books and careless tools give to ordinary chapters. */
const CHAPTER_ALIASES = new Set(['text/x-oeb1-document', 'application/xml', 'text/xml', 'application/xhtml', '']);

export class Book {
  readonly title: string;
  readonly language: string | null;
  /** The book brings its own fonts. */
  readonly hasFonts: boolean;
  /** Every page of the book is a picture or a fixed arrangement. */
  readonly fixedLayout: boolean;

  private constructor(
    readonly epub: EPUB,
    /** The same book gets the same key each time, also when its file is moved or renamed. */
    readonly key: string,
    private readonly present: (section: Section) => boolean,
    private readonly text: (section: Section) => Promise<string | null>,
    private readonly blob: (name: string) => Promise<Blob | null>,
  ) {
    this.title = localized(epub.metadata.title) || 'EPUB';
    this.language = bookLanguage(epub.metadata.language);
    this.hasFonts = epub.resources.manifest.some(item => /font|opentype/i.test(item.mediaType ?? '') || /\.(ttf|otf|woff2?)$/i.test(item.href));
    this.fixedLayout = epub.rendition.layout === 'pre-paginated';
    epub.transformTarget.addEventListener('load', event => {
      const { detail } = event as CustomEvent<{ isScript: boolean; allow: boolean }>;
      if (detail.isScript) detail.allow = false;
    });
    epub.transformTarget.addEventListener('data', event => {
      const { detail } = event as CustomEvent<{ data: unknown; type: string }>;
      const type = detail.type;
      if (MARKUP.has(type)) detail.data = Promise.resolve(detail.data).then(data => this.prepare(String(data), type));
      if (type === 'text/css' && !this.fixedLayout) detail.data = Promise.resolve(detail.data).then(data => adaptCss(String(data)));
      // The text is already decoded, so an encoding declared inside it no longer applies.
      if (MARKUP.has(type) || type === 'text/css') detail.type = `${type}; charset=utf-8`;
    });
  }

  static async open(data: Uint8Array): Promise<Book> {
    const archive = await Archive.open(data).catch(() => {
      throw new BookError('notEpub');
    });
    if (archive.encrypted) throw new BookError('protected');
    const container = await containerOf(archive);
    const encryption = await readEncryption(archive);

    const epub = new EPUB({
      loadText: async name => {
        if (name === 'META-INF/container.xml') return container;
        if (name === 'META-INF/encryption.xml') return encryption.xml;
        return detachMedia(await archive.text(name));
      },
      loadBlob: name => archive.blob(name),
      getSize: name => archive.size(name),
    });
    try {
      await epub.init();
    } catch (error) {
      if (encryption.locked.size) throw new BookError('protected', await protectionName(archive));
      throw new BookError('invalid', error instanceof Error ? error.message : String(error));
    }

    if (epub.sections.some(section => encryption.locked.has(section.id))) {
      throw new BookError('protected', await protectionName(archive));
    }
    const chapters = new Set(epub.sections.map(section => section.id));
    for (const item of epub.resources.manifest) {
      if (chapters.has(item.href) && CHAPTER_ALIASES.has(item.mediaType ?? '')) item.mediaType = XHTML;
    }
    if (!epub.sections.some(section => archive.has(section.id))) throw new BookError('invalid', 'no chapters');
    return new Book(epub, await bookKey(epub, archive), section => archive.has(section.id), section => archive.text(section.id), name => archive.blob(name));
  }

  /** The chapters in the reading order, without those that the file lacks. */
  get readingOrder(): Section[] {
    const present = this.epub.sections.filter(this.present);
    const linear = present.filter(section => section.linear !== 'no');
    return linear.length ? linear : present;
  }

  firstSection(): Section {
    const [section] = this.readingOrder;
    if (!section) throw new BookError('invalid', 'no chapters');
    return section;
  }

  /** The next (1) or previous (-1) chapter in the reading order, or null at the end of the book. */
  neighbour(from: Section, step: 1 | -1): Section | null {
    const { sections } = this.epub;
    const order = new Set(this.readingOrder);
    for (let i = sections.indexOf(from) + step; i >= 0 && i < sections.length; i += step) {
      const section = sections[i];
      if (section && order.has(section)) return section;
    }
    return null;
  }

  /** Where a link inside the book leads, or null when its target is not a chapter. */
  resolve(from: Section, href: string): Target | null {
    return this.locate(from.resolveHref(href));
  }

  /** The chapter and place of a path from the root of the book, as the table of contents gives them. */
  locate(href: string): Target | null {
    const [path = '', fragment = ''] = href.split('#');
    const section = this.epub.sections.find(s => s.id === path) ?? this.epub.sections.find(s => s.id === decodePath(path));
    return section ? { section, fragment: decodePath(fragment) } : null;
  }

  /** The type of a file of the book, when the book gives it. */
  typeOf(href: string): string | null {
    return this.epub.resources.manifest.find(item => item.href === href || item.href === decodePath(href))?.mediaType ?? null;
  }

  /** A recording from the book. It also finds one that the manifest does not name. */
  async file(href: string, type: string): Promise<Blob | null> {
    const blob = await this.blob(href.replace(/[?#].*/, ''));
    return blob && new Blob([blob], { type });
  }

  /** A chapter with the same text as the shown one, without its styles and images. */
  async document(section: Section): Promise<Document | null> {
    const markup = await this.text(section);
    if (!markup) return null;
    const type = this.epub.resources.manifest.find(item => item.href === section.id)?.mediaType;
    const parse = (as: string) => new DOMParser().parseFromString(markup, as as DOMParserSupportedType);
    let doc = parse(type && MARKUP.has(type) ? type : XHTML);
    // The same way out as in epub.js.
    if (doc.querySelector('parsererror') || !doc.documentElement.namespaceURI) doc = parse('text/html');
    clean(doc);
    return doc;
  }

  private prepare(markup: string, type: string): string {
    const doc = new DOMParser().parseFromString(markup, type as DOMParserSupportedType);
    clean(doc);
    if (!this.fixedLayout) {
      for (const style of doc.querySelectorAll('style')) style.textContent = adaptCss(style.textContent ?? '');
      for (const element of doc.querySelectorAll('[style]')) element.setAttribute('style', adaptCss(element.getAttribute('style') ?? ''));
    }
    if (type !== 'image/svg+xml') ensureLanguage(doc, this.language);
    return type === 'text/html' ? `<!DOCTYPE html>${doc.documentElement.outerHTML}` : new XMLSerializer().serializeToString(doc);
  }
}

/**
 * Hides the addresses of recordings from epub.js, which would unpack them all before it shows the chapter. The reader
 * loads them itself (src/webview/media).
 */
function detachMedia(markup: string | null): string | null {
  if (!markup || !/<(audio|video)\b/i.test(markup)) return markup;
  return markup.replace(/<(audio|video|source)\b[^>]*>/gi, tag => tag.replace(/(\s)src(?=\s*=)/i, '$1data-reader-src'));
}

/** Everything that changes the text or the elements of a chapter. */
function clean(doc: Document): void {
  // Some books keep their formulas in scripts, so this comes first.
  convertTex(doc);
  sanitizeDocument(doc);
  prepareMath(doc);
  for (const aside of doc.querySelectorAll('aside')) if (isHiddenNote(aside)) aside.setAttribute('data-reader-note', '');
}

/** Without container.xml the only package document in the archive is still a good guess. */
async function containerOf(archive: Archive): Promise<string> {
  const container = await archive.text('META-INF/container.xml');
  if (container) return container;
  const opf = archive.names().find(name => /\.opf$/i.test(name));
  if (!opf) throw new BookError('notEpub');
  const doc = document.implementation.createDocument('urn:oasis:names:tc:opendocument:xmlns:container', 'container');
  const rootfile = doc.createElementNS(doc.documentElement.namespaceURI, 'rootfile');
  rootfile.setAttribute('full-path', opf);
  rootfile.setAttribute('media-type', 'application/oebps-package+xml');
  doc.documentElement.append(rootfile);
  return new XMLSerializer().serializeToString(doc);
}

async function bookKey(epub: EPUB, archive: Archive): Promise<string> {
  const { identifier } = epub.metadata;
  const id = (typeof identifier === 'object' ? identifier.value : identifier)?.trim();
  // The title tells apart the books of careless tools that give all of them the same identifier.
  if (id) return `${id}|${localized(epub.metadata.title)}`;
  const opf = archive.names().find(name => /\.opf$/i.test(name)) ?? '';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((await archive.text(opf)) ?? ''));
  return `sha256:${Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** foliate-js gives a string, or a map from language to string. */
function localized(value: string | Record<string, string> | undefined): string {
  if (!value) return '';
  return typeof value === 'string' ? value : (Object.values(value)[0] ?? '');
}
