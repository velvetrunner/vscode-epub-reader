const XML = 'http://www.w3.org/XML/1998/namespace';

/** The first valid language of the book, in its canonical form ("bul" becomes "bg"). */
export function bookLanguage(languages: string | string[] | undefined): string | null {
  for (const language of [languages ?? []].flat()) {
    try {
      const [tag] = Intl.getCanonicalLocales(language.trim().replaceAll('_', '-'));
      if (tag && !/^(und|mul|zxx)\b/.test(tag)) return tag;
    } catch {
      // Not a language tag, for example "Bulgarian".
    }
  }
  return null;
}

/**
 * The language selects the Bulgarian letterforms, the hyphenation and the voice of a screen reader.
 * A chapter that names its own language keeps it.
 */
export function ensureLanguage(doc: Document, language: string | null): void {
  const root = doc.documentElement;
  const own = root.getAttribute('lang') || root.getAttributeNS(XML, 'lang') || root.getAttribute('xml:lang');
  const value = own || language;
  if (value && !root.getAttribute('lang')) root.setAttribute('lang', value);
}
