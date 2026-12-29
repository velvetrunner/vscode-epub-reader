/**
 * Removes everything that could run a script or leave the page. The sandbox and the CSP already block
 * scripts, so this is the third, independent layer.
 */
const FORBIDDEN = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'form', 'meta']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'data', 'poster', 'to', 'from', 'values']);
const MEDIA = new Set(['audio', 'video', 'source', 'track']);
const SAFE_META = /^(viewport|description|author|generator)$/i;

export function sanitizeDocument(doc: Document): void {
  for (const element of [...doc.querySelectorAll('*')]) {
    if (isForbidden(element)) {
      element.remove();
      continue;
    }
    if (MEDIA.has(element.localName.toLowerCase())) stopMedia(element);
    for (const { name, localName, value } of [...element.attributes]) {
      const key = localName.toLowerCase();
      if (key.startsWith('on') || (URL_ATTRIBUTES.has(key) && isScriptUrl(value))) element.removeAttribute(name);
    }
  }
}

/** A recording loads and plays only through the reader. Otherwise the book could reach the web by itself. */
function stopMedia(element: Element): void {
  const src = element.getAttribute('src');
  if (src !== null && !element.hasAttribute('data-reader-src')) element.setAttribute('data-reader-src', src);
  element.removeAttribute('src');
  element.removeAttribute('autoplay');
}

function isForbidden(element: Element): boolean {
  const name = element.localName.toLowerCase();
  if (!FORBIDDEN.has(name)) return false;
  // <meta charset> and descriptive metadata are harmless; http-equiv (refresh, CSP) is not.
  return !(name === 'meta' && !element.hasAttribute('http-equiv') && (element.hasAttribute('charset') || SAFE_META.test(element.getAttribute('name') ?? '')));
}

function isScriptUrl(value: string): boolean {
  // Browsers ignore control characters and spaces inside a URL's scheme.
  return /(^|;)(javascript|vbscript):/i.test(value.replace(/[\u0000-\u0020]/g, ''));
}
