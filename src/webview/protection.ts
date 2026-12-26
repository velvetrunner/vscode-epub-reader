import { decodePath, type Archive } from './archive';

/** Font obfuscation is not DRM: the key is in the book itself, and every reader may undo it. */
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
const ENC = 'http://www.w3.org/2001/04/xmlenc#';

export interface Encryption {
  /** encryption.xml with the paths in the form that the rest of the reader uses. */
  readonly xml: string | null;
  /** Files that only the DRM system can decrypt. */
  readonly locked: ReadonlySet<string>;
}

export async function readEncryption(archive: Archive): Promise<Encryption> {
  const source = await archive.text('META-INF/encryption.xml');
  if (!source) return { xml: null, locked: new Set() };
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.querySelector('parsererror')) return { xml: null, locked: new Set() };

  const locked = new Set<string>();
  for (const data of doc.getElementsByTagNameNS(ENC, 'EncryptedData')) {
    const reference = data.getElementsByTagNameNS(ENC, 'CipherReference')[0];
    const uri = reference?.getAttribute('URI');
    if (!reference || !uri) continue;
    const path = decodePath(uri).replace(/^\/+/, '');
    reference.setAttribute('URI', path);
    const algorithm = data.getElementsByTagNameNS(ENC, 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? '';
    if (!FONT_OBFUSCATION.has(algorithm)) locked.add(path);
  }
  return { xml: new XMLSerializer().serializeToString(doc), locked };
}

/** The name of the DRM system, or an empty string when it is not known. */
export async function protectionName(archive: Archive): Promise<string> {
  if (archive.has('META-INF/license.lcpl')) return 'Readium LCP';
  if (archive.has('META-INF/sinf.xml')) return 'Apple FairPlay';
  const rights = await archive.text('META-INF/rights.xml');
  if (!rights) return '';
  if (/kobo|kdrm/i.test(rights)) return 'Kobo';
  if (/ns\.adobe\.com\/adept/i.test(rights)) return 'Adobe ADEPT';
  return '';
}
