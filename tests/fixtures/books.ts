import { zipSync, strToU8, type Zippable } from 'fflate';

export const xhtml = (title: string, body: string, head = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="bg" xml:lang="bg">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/>${head}</head>
<body>${body}</body></html>`;

/** Builds a small EPUB 3 book. Every test book is generated, so the repository holds no copyrighted text. */
export function makeBook(chapter: string, extra: Zippable = {}): Uint8Array {
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    'OEBPS/book.opf': strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:6f1b1c52-1f0f-4c37-9c0e-0a7a1b0f0001</dc:identifier><dc:title>Пробна книга</dc:title><dc:language>bg</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="img" href="dot.svg" media-type="image/svg+xml"/><item id="js" href="evil.js" media-type="text/javascript"/></manifest><spine><itemref idref="c1"/></spine></package>`),
    'OEBPS/nav.xhtml': strToU8(xhtml('Съдържание', '<nav epub:type="toc"><ol><li><a href="c1.xhtml">Глава първа</a></li></ol></nav>')),
    'OEBPS/style.css': strToU8('h1 { letter-spacing: 3px; }'),
    'OEBPS/dot.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'),
    'OEBPS/evil.js': strToU8('parent.pwned = "file"; top.pwned = "file";'),
    'OEBPS/c1.xhtml': strToU8(chapter),
    ...extra,
  });
}

export const plainBook = (extra?: Zippable) =>
  makeBook(
    xhtml(
      'Глава първа',
      `<h1>Глава първа</h1>
<p id="styled" style="margin-left: 37px">Железният път към Витоша.</p>
<p lang="sa">धर्मक्षेत्रे कुरुक्षेत्रे</p>
<p><img id="dot" src="dot.svg" alt=""/> <a id="web" href="https://example.org/">връзка</a></p>
<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac id="frac"><mi>a</mi><mi>b</mi></mfrac></math>`,
    ),
    extra,
  );

export const hostileBook = () =>
  makeBook(
    xhtml(
      'Лоша глава',
      `<h1 onclick="parent.pwned = 'onclick'">Лоша глава</h1>
<script>parent.pwned = "inline"</script>
<img src="missing.png" onerror="parent.pwned = 'onerror'" alt=""/>
<a id="js" href="java&#9;script:parent.pwned = 'link'">връзка</a>
<svg xmlns="http://www.w3.org/2000/svg" onload="parent.pwned = 'svg'"><a href="javascript:parent.pwned = 'svg link'"><text y="20">x</text></a></svg>
<iframe src="https://example.org/"></iframe>
<img id="tracker" src="https://example.org/track.png" alt=""/>`,
      '<script src="evil.js"></script><meta http-equiv="refresh" content="0;url=https://example.org/"/>',
    ),
  );

export interface Item {
  path: string;
  /** The name in the ZIP file, when it differs from the manifest. */
  storedAs?: string;
  type?: string;
  data: Uint8Array | string;
  properties?: string;
  /** Leave the file out of the reading order. */
  resource?: boolean;
}

/** A book with full control over its parts, for the cases that real books get wrong. */
export function customBook(options: {
  items: Item[];
  metadata?: string;
  spineAttributes?: string;
  files?: Zippable;
  container?: boolean;
  version?: string;
}): Uint8Array {
  const bytes = (data: Uint8Array | string) => (typeof data === 'string' ? strToU8(data) : data);
  const { items } = options;
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'book.opf': strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${options.version ?? '3.0'}" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${options.metadata ?? '<dc:identifier id="id">test</dc:identifier><dc:title>Test</dc:title><dc:language>bg</dc:language>'}</metadata><manifest>${items.map((item, i) => `<item id="i${i}" href="${encodeURI(item.path)}" media-type="${item.type ?? 'application/xhtml+xml'}"${item.properties ? ` properties="${item.properties}"` : ''}/>`).join('')}</manifest><spine ${options.spineAttributes ?? ''}>${items.map((item, i) => (item.resource ? '' : `<itemref idref="i${i}"/>`)).join('')}</spine></package>`),
  };
  if (options.container !== false) {
    files['META-INF/container.xml'] = strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  }
  for (const item of items) files[item.storedAs ?? item.path] = bytes(item.data);
  return zipSync({ ...files, ...options.files });
}

export function encryptionXml(entries: { path: string; algorithm: string }[]): Uint8Array {
  return strToU8(`<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">${entries.map(e => `<enc:EncryptedData><enc:EncryptionMethod Algorithm="${e.algorithm}"/><enc:CipherData><enc:CipherReference URI="${encodeURI(e.path)}"/></enc:CipherData></enc:EncryptedData>`).join('')}</encryption>`);
}

/** A book of several pages, to check what VS Code remembers. */
export const longBook = () =>
  customBook({
    metadata: '<dc:identifier id="id">long</dc:identifier><dc:title>Дълга книга</dc:title><dc:language>bg</dc:language>',
    items: [{ path: 'c1.xhtml', data: xhtml('Дълга', `<h1>Дълга глава</h1>${Array.from({ length: 200 }, (_, i) => `<p>${i}. ${'Железният път към Витоша. '.repeat(12)}</p>`).join('')}`) }],
  });
