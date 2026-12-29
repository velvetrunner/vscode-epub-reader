import type { Section } from '../../vendor/foliate-js/epub';
import type { Book } from '../book';

/** A recording as the book gives it: a path from the root of the book, or an address on the web. */
export interface Source {
  readonly href: string;
  readonly type: string;
}

/** Gets a file from the web through the extension, which may also read servers that do not allow a page to. */
export type Fetch = (url: string) => Promise<Uint8Array<ArrayBuffer> | null>;

type Decoder = typeof import('../../decoder/decoder');

const XHTML = 'http://www.w3.org/1999/xhtml';
/** What every build of Chromium plays. */
const COMMON = /\b(mpeg|mp3|flac|wav|x-wav|wave)\b/i;
const COMMON_NAME = /\.(mp3|flac|wav|oga)$/i;

const isWeb = (href: string) => /^https?:/i.test(href);
/** The address of the first recording that is on the web. */
export const webAddress = (sources: Source[]) => sources.find(({ href }) => isWeb(href))?.href;

/** The recordings of an <audio> or <video>, the most common formats first. */
export function sourcesOf(element: Element, book: Book, section: Section): Source[] {
  const found = [element, ...element.querySelectorAll('source')].flatMap(from => {
    const src = from.getAttribute('data-reader-src')?.trim();
    if (!src) return [];
    if (book.epub.isExternal(src)) return isWeb(src) ? [{ href: src, type: from.getAttribute('type') ?? '' }] : [];
    const href = section.resolveHref(src);
    return [{ href, type: book.typeOf(href) ?? from.getAttribute('type') ?? '' }];
  });
  const rank = ({ href, type }: Source) => (COMMON.test(type) || COMMON_NAME.test(href.replace(/[?#].*/, '')) ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b));
}

let decoder: Promise<Decoder> | undefined;
const { nonce = '' } = (document.currentScript ?? {}) as HTMLScriptElement;

/** The part with the decoders is a script of its own. */
function loadDecoder(): Promise<Decoder> {
  return (decoder ??= new Promise<Decoder>((resolve, reject) => {
    const script = document.createElement('script');
    script.nonce = nonce;
    script.src = document.body.dataset['decoder'] ?? '';
    script.addEventListener('load', () => resolve((globalThis as unknown as { readerDecoder: Decoder }).readerDecoder));
    script.addEventListener('error', () => {
      decoder = undefined;
      reject(new Error('the decoder is missing'));
    });
    document.head.append(script);
  }));
}

function open(element: HTMLMediaElement, url: string): Promise<boolean> {
  return new Promise(resolve => {
    const finish = (ok: boolean) => () => {
      element.removeEventListener('loadedmetadata', good);
      element.removeEventListener('error', bad);
      resolve(ok);
    };
    const good = finish(true);
    const bad = finish(false);
    element.addEventListener('loadedmetadata', good);
    element.addEventListener('error', bad);
    element.preload = 'metadata';
    element.src = url;
  });
}

const playsAac = () => new Audio().canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '';

/**
 * Gives the element the first recording that can be played, by the browser itself or else by the reader's decoder.
 * Returns a function that frees it, or null when none can be played.
 */
export async function load(element: HTMLMediaElement, sources: Source[], book: Book, fetch: Fetch): Promise<(() => void) | null> {
  const blobs = new Map<Source, Promise<Blob | null>>();
  const blobOf = (source: Source) => {
    const { href, type } = source;
    const read = async () => {
      if (!isWeb(href)) return book.file(href, type);
      const data = await fetch(href);
      return data && new Blob([data], { type });
    };
    if (!blobs.has(source)) blobs.set(source, read().catch(() => null));
    return blobs.get(source)!;
  };
  const isVideo = element.localName === 'video';
  for (const source of sources) {
    // A page may load only from safe addresses, and most servers have both.
    if (isWeb(source.href)) {
      if (await open(element, source.href.replace(/^http:/i, 'https:'))) return () => empty(element);
      continue;
    }
    const blob = await blobOf(source);
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    if (await open(element, url)) {
      const sound = isVideo && !playsAac() ? await loadDecoder().then(({ accompany }) => accompany(element as HTMLVideoElement, blob)).catch(() => null) : null;
      return () => {
        sound?.();
        empty(element);
        URL.revokeObjectURL(url);
      };
    }
    URL.revokeObjectURL(url);
  }
  if (!isVideo) {
    for (const source of sources) {
      const blob = await blobOf(source);
      const end = blob && (await loadDecoder().then(({ attach }) => attach(element, blob)).catch(() => null));
      if (end) {
        return () => {
          end();
          empty(element);
        };
      }
    }
  }
  empty(element);
  return null;
}

function empty(element: HTMLMediaElement): void {
  element.pause();
  element.removeAttribute('src');
  element.load();
}

/** What a recording is called: by the book itself, or by the caption or the short paragraph before it. */
export function titleOf(element: Element): string {
  const near = [element.closest('figure')?.querySelector('figcaption'), element.previousElementSibling, element.parentElement?.previousElementSibling];
  const texts = [element.getAttribute('aria-label'), element.getAttribute('title'), ...near.map(other => other?.textContent)];
  return texts.map(text => text?.replace(/\s+/g, ' ').trim() ?? '').find(text => text && text.length <= 120) ?? '';
}

/** Puts another element in the place of a media element. One for one, or the stored positions in the chapter would move. */
export function replaceWith(old: Element, name: string): HTMLElement {
  const host = old.ownerDocument.createElementNS(XHTML, name) as HTMLElement;
  for (const attribute of ['id', 'class', 'style', 'lang', 'hidden']) {
    const value = old.getAttribute(attribute);
    if (value !== null) host.setAttribute(attribute, value);
  }
  old.replaceWith(host);
  return host;
}
