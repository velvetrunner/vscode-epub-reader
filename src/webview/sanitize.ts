/**
 * Removes everything that could run a script or leave the page. The sandbox and the CSP already block
 * scripts, so this is the third, independent layer.
 */
const FORBIDDEN = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'form', 'meta']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'data', 'poster', 'to', 'from', 'values']);
const SAFE_META = /^(viewport|description|author|generator)$/i;

export async function sanitizeMarkup(data: unknown, type: string): Promise<string> {
  const source = data instanceof Blob ? await data.text() : String(data);
  const doc = new DOMParser().parseFromString(source, type as DOMParserSupportedType);
  sanitizeDocument(doc);
  return type === 'text/html' ? `<!DOCTYPE html>${doc.documentElement.outerHTML}` : new XMLSerializer().serializeToString(doc);
}

export function sanitizeDocument(doc: Document): void {
  for (const element of [...doc.querySelectorAll('*')]) {
    if (isForbidden(element)) {
      element.remove();
      continue;
    }
    for (const { name, localName, value } of [...element.attributes]) {
      const key = localName.toLowerCase();
      if (key.startsWith('on') || (URL_ATTRIBUTES.has(key) && isScriptUrl(value))) element.removeAttribute(name);
    }
  }
}

function isForbidden(element: Element): boolean {
  const name = element.localName.toLowerCase();
  if (!FORBIDDEN.has(name)) return false;
  // <meta charset> and descriptive metadata are harmless; http-equiv (refresh, CSP) is not.
  return !(name === 'meta' && !element.hasAttribute('http-equiv') && (element.hasAttribute('charset') || SAFE_META.test(element.getAttribute('name') ?? '')));
}

function isScriptUrl(value: string): boolean {
  // Browsers ignore control characters and spaces inside a URL's scheme.
  // eslint-disable-next-line no-control-regex
  return /(^|;)(javascript|vbscript):/i.test(value.replace(/[\u0000-\u0020]/g, ''));
}
