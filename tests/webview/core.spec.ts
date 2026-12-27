import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { strToU8 } from 'fflate';
import { customBook, encryptionXml, xhtml, type Item } from '../fixtures/books';
import { wideFont } from '../fixtures/wideFont';
import { fontLoaded, openInPage, pwned } from './page';

const IDPF = 'http://www.idpf.org/2008/embedding';
const ADOBE = 'http://ns.adobe.com/pdf/enc#RC';
const AES = 'http://www.w3.org/2001/04/xmlenc#aes128-cbc';

const book = (page: Page) => page.frameLocator('iframe.book');
const status = (page: Page) => page.locator('.status');
const chapter = (body: string, head = ''): Item => ({ path: 'c1.xhtml', data: xhtml('Глава', body, head) });

/** XOR of the start of the font with a repeated key, as both obfuscation methods do it. */
function obfuscate(font: Uint8Array, key: Uint8Array, length: number): Uint8Array {
  return font.map((byte, i) => (i < length ? byte ^ key[i % key.length]! : byte));
}

function fontBook(identifier: string, algorithm: string, key: Uint8Array, length: number): Uint8Array {
  return customBook({
    metadata: `<dc:identifier id="id">${identifier}</dc:identifier><dc:title>Test</dc:title>`,
    items: [
      chapter('<h1>Шрифт</h1><p><span id="w" style="font: 20px Wide">W</span></p>', '<style>@font-face { font-family: Wide; src: url("fonts/Моят шрифт.ttf") }</style>'),
      { path: 'fonts/Моят шрифт.ttf', type: 'font/ttf', data: obfuscate(wideFont, key, length), resource: true },
    ],
    files: { 'META-INF/encryption.xml': encryptionXml([{ path: 'fonts/Моят шрифт.ttf', algorithm }]) },
  });
}

async function expectWideFont(page: Page): Promise<void> {
  await expect(book(page).locator('h1')).toBeVisible();
  await expect.poll(async () => (await book(page).locator('#w').boundingBox())!.width).toBeCloseTo(100, 0);
}

test.describe('fonts', () => {
  test('IDPF obfuscation', async ({ page }) => {
    const identifier = 'urn:uuid:6f1b1c52-1f0f-4c37-9c0e-0a7a1b0f0001';
    await openInPage(page, fontBook(` ${identifier}\n`, IDPF, createHash('sha1').update(identifier).digest(), 1040), { appearance: { size: 100 } });
    await expectWideFont(page);
  });
  for (const uuid of ['6f1b1c52-1f0f-4c37-9c0e-0a7a1b0f0001', '6F1B1C52-1F0F-4C37-9C0E-0A7A1B0F0001']) {
    test(`Adobe obfuscation, identifier ${uuid}`, async ({ page }) => {
      await openInPage(page, fontBook(`urn:uuid:${uuid}`, ADOBE, Buffer.from(uuid.replaceAll('-', ''), 'hex'), 1024), { appearance: { size: 100 } });
      await expectWideFont(page);
    });
  }
});

test.describe('DRM', () => {
  const locked = (files: Record<string, Uint8Array>) =>
    customBook({ items: [{ path: 'c1.xhtml', data: 'scrambled' }], files: { 'META-INF/encryption.xml': encryptionXml([{ path: 'c1.xhtml', algorithm: AES }]), ...files } });
  const cases: [string, Record<string, Uint8Array>, string][] = [
    ['Adobe ADEPT', { 'META-INF/rights.xml': strToU8('<rights xmlns="http://ns.adobe.com/adept"/>') }, 'protected by Adobe ADEPT'],
    ['Readium LCP', { 'META-INF/license.lcpl': strToU8('{}') }, 'protected by Readium LCP'],
    ['Apple FairPlay', { 'META-INF/sinf.xml': strToU8('<sinf/>') }, 'protected by Apple FairPlay'],
    ['an unknown system', {}, 'protected'],
  ];
  for (const [name, files, message] of cases) {
    test(`reports ${name}`, async ({ page }) => {
      await openInPage(page, locked(files));
      await expect(status(page)).toHaveText(message);
      await expect(page.locator('iframe.book')).toHaveCount(0);
    });
  }
  test('opens a book that only carries a rights file', async ({ page }) => {
    await openInPage(page, customBook({ items: [chapter('<h1>Отворена</h1>')], files: { 'META-INF/rights.xml': strToU8('<rights xmlns="http://ns.adobe.com/adept"/>') } }));
    await expect(book(page).locator('h1')).toHaveText('Отворена');
  });
});

test.describe('books that bend the rules', () => {
  test('EPUB 2 with windows-1251 text and an old chapter type', async ({ page }) => {
    const text = '<?xml version="1.0" encoding="windows-1251"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title/><link rel="stylesheet" type="text/css" href="s.css"/></head><body><h1>Железният светилник</h1></body></html>';
    const cp1251 = Uint8Array.from(text, c => (c >= 'А' && c <= 'я' ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0)));
    await openInPage(page, customBook({
      version: '2.0',
      spineAttributes: 'toc="i1"',
      items: [
        { path: 'c1.html', type: 'text/x-oeb1-document', data: cp1251 },
        { path: 'toc.ncx', type: 'application/x-dtbncx+xml', data: '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap/></ncx>', resource: true },
        { path: 's.css', type: 'text/css', data: '@charset "windows-1251"; h1 { letter-spacing: 2px; }', resource: true },
      ],
    }));
    await expect(book(page).locator('h1')).toHaveText('Железният светилник');
    await expect(book(page).locator('h1')).toHaveCSS('letter-spacing', '2px');
  });
  test('UTF-16 chapter', async ({ page }) => {
    const data = Buffer.from(`\uFEFF<?xml version="1.0" encoding="utf-16"?>${xhtml('x', '<h1>धर्म</h1>').replace(/^<\?xml[^>]*\?>/, '')}`, 'utf16le');
    await openInPage(page, customBook({ items: [{ path: 'c1.xhtml', data: new Uint8Array(data) }] }));
    await expect(book(page).locator('h1')).toHaveText('धर्म');
  });
  test('named entities without a DTD keep the chapter valid XHTML', async ({ page }) => {
    await openInPage(page, customBook({ items: [chapter('<h1 id="a">А&nbsp;&mdash;&nbsp;Б &amp; В</h1><p><a id="empty"/>текст</p>')] }));
    await expect(book(page).locator('h1')).toHaveText('А\u00a0—\u00a0Б & В');
    expect(await book(page).locator('#empty').evaluate(a => [a.ownerDocument.contentType, a.childNodes.length])).toEqual(['application/xhtml+xml', 0]);
  });
  test('a chapter that is not well-formed is still shown and still sanitized', async ({ page }) => {
    await openInPage(page, customBook({ items: [{ path: 'c1.xhtml', data: '<html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="windows-1251"></head><body><h1>Счупена<p>глава<br><script>parent.pwned = 1</script><b onclick="parent.pwned = 2">x</body>' }] }));
    await expect(book(page).locator('h1')).toContainText('Счупена');
    await book(page).locator('b').click();
    expect(await pwned(page)).toBeUndefined();
    await expect(book(page).locator('script')).toHaveCount(0);
  });
  test('missing container.xml and a path that differs in case', async ({ page }) => {
    const data = customBook({ container: false, items: [{ path: 'Text/C1.xhtml', storedAs: 'text/c1.XHTML', data: xhtml('x', '<h1>Намерена</h1>') }] });
    await openInPage(page, data);
    await expect(book(page).locator('h1')).toHaveText('Намерена');
  });
  test('a ZIP file that is not a book', async ({ page }) => {
    const { zipSync } = await import('fflate');
    await openInPage(page, zipSync({ 'readme.txt': strToU8('hello') }));
    await expect(status(page)).toHaveText('not an epub');
  });
  test('a book without chapters', async ({ page }) => {
    await openInPage(page, customBook({ items: [] }));
    await expect(status(page)).toHaveText(/^invalid: /);
  });
});

test('language: the book fills in what a chapter leaves out', async ({ page }) => {
  const bare = (body: string, attributes = '') => `<html xmlns="http://www.w3.org/1999/xhtml" ${attributes}><head><title/></head><body>${body}</body></html>`;
  await openInPage(page, customBook({
    metadata: '<dc:identifier id="id">x</dc:identifier><dc:title>x</dc:title><dc:language>Bulgarian</dc:language><dc:language>bul</dc:language>',
    items: [
      { path: 'c1.xhtml', data: bare('<h1>Първа</h1><p lang="sa">धर्म</p><a id="next" href="c2.xhtml">next</a>') },
      { path: 'c2.xhtml', data: bare('<h1>Second</h1>', 'xml:lang="en"') },
    ],
  }));
  await expect(book(page).locator('html')).toHaveAttribute('lang', 'bg');
  await expect(book(page).locator('p')).toHaveAttribute('lang', 'sa');
  await book(page).locator('#next').click();
  await expect(book(page).locator('html')).toHaveAttribute('lang', 'en');
});

test('links inside the book lead to the chapter and the place', async ({ page }) => {
  await openInPage(page, customBook({
    items: [
      { path: 'text/c1.xhtml', data: xhtml('1', '<h1>Първа</h1><a id="go" href="%D0%B3%D0%BB%D0%B0%D0%B2%D0%B0%202.xhtml#%D0%BA%D1%80%D0%B0%D0%B9">напред</a>') },
      { path: 'text/глава 2.xhtml', data: xhtml('2', '<h1>Втора</h1><div style="height: 5000px"></div><p id="край">Край</p><a id="back" href="../text/c1.xhtml">назад</a>') },
    ],
  }));
  // Otherwise the link can move under the pointer. The next test clicks while the fonts load.
  await expect.poll(() => fontLoaded(page)).toBe(true);
  await expect(page.locator('iframe.book')).not.toHaveClass(/loading/);
  await book(page).locator('#go').click();
  await expect(book(page).locator('h1')).toHaveText('Втора');
  await expect(book(page).locator('#край')).toBeInViewport();
  await book(page).locator('#back').click();
  await expect(book(page).locator('h1')).toHaveText('Първа');
});

test('a link clicked while the fonts still load is followed', async ({ page }) => {
  await openInPage(page, customBook({
    items: [
      { path: 'c1.xhtml', data: xhtml('1', '<h1>Първа</h1><a id="go" href="c2.xhtml">напред</a>') },
      { path: 'c2.xhtml', data: xhtml('2', '<h1>Втора</h1>') },
    ],
  }), { fontDelay: 700 });
  await book(page).locator('#go').click();
  await expect(book(page).locator('h1')).toHaveText('Втора');
});

test('the keys change the chapter in the reading order', async ({ page }) => {
  const tall = '<div style="height: 3000px"></div><p id="end">край</p>';
  await openInPage(page, customBook({
    items: [
      { path: 'c1.xhtml', data: xhtml('1', '<h1>Корица</h1>') },
      { path: 'nav.xhtml', data: xhtml('n', '<h1>Извън реда</h1>'), resource: true },
      { path: 'c2.xhtml', data: xhtml('2', `<h1>Първа</h1>${tall}`) },
      { path: 'c3.xhtml', data: xhtml('3', '<h1>Втора</h1>') },
    ],
  }));
  const heading = book(page).locator('h1');
  await expect(heading).toHaveText('Корица');
  await expect(page.locator('iframe.book')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(heading).toHaveText('Първа');
  await expect(heading).toBeInViewport();
  await page.keyboard.press('PageDown');
  await expect(heading).not.toBeInViewport();
  await expect(heading).toHaveText('Първа');
  await page.keyboard.press('End');
  await expect(book(page).locator('#end')).toBeInViewport();
  await page.keyboard.press('Space');
  await expect(heading).toHaveText('Втора');
  await page.keyboard.press('ArrowRight');
  await expect(heading).toHaveText('Втора');
  await page.keyboard.press('PageUp');
  await expect(heading).toHaveText('Първа');
  await expect(book(page).locator('#end')).toBeInViewport();
});
