/** Decodes a text file of a book: by its byte order mark, as UTF-8, or by the encoding it declares. */
export function decodeText(bytes: Uint8Array, name: string): string {
  const text = decode(bytes, encodingOf(bytes));
  if (/\.css$/i.test(name)) return text.replace(/^\s*@charset\s+["'][^"']*["']\s*;/i, '');
  // The text is Unicode from here on, so a declaration of another encoding would be wrong.
  const markup = text.trimStart().replace(/^<\?xml\s[^>]*\?>\s*/, '');
  return /<!ENTITY\s/.test(markup) ? markup : replaceNamedEntities(markup);
}

function encodingOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  // Text in another encoding is practically never valid UTF-8, while UTF-8 files with a wrong label are common.
  if (isUtf8(bytes)) return 'utf-8';
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  const declared =
    /^\s*<\?xml\s[^>]*?encoding\s*=\s*["']([\w-]+)["']/.exec(start)?.[1] ??
    /^\s*@charset\s+["']([\w-]+)["']/i.exec(start)?.[1] ??
    /<meta\s[^>]*?charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1];
  // A file that can be read as ASCII bytes is not UTF-16, whatever it declares.
  return declared && !/^utf-?16/i.test(declared) ? declared : 'utf-8';
}

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function decode(bytes: Uint8Array, encoding: string): string {
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const XML_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos']);
const known = new Map<string, string>();

/** XML knows five named entities. Books use &nbsp; and others without the DTD that defines them. */
function replaceNamedEntities(markup: string): string {
  return markup.replace(/&([a-z][a-z0-9]*);/gi, (entity, name: string) => {
    if (XML_ENTITIES.has(name)) return entity;
    let value = known.get(name);
    if (value === undefined) {
      value = new DOMParser().parseFromString(entity, 'text/html').documentElement.textContent ?? entity;
      known.set(name, value);
    }
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  });
}
