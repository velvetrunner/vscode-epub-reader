import { expect, test, type Page } from '@playwright/test';
import type { Appearance } from '../../src/shared/appearance';
import { contrast, parseColor, type Rgb } from '../../src/webview/color';
import { customBook, xhtml, type Item } from '../fixtures/books';
import { chapterShown, fontLoaded, openInPage, progress, sent, tell } from './page';
import { DEFAULT_APPEARANCE } from '../../src/shared/appearance';

const WORDS = 'Железният път към Витоша минава през стари градини, а отгоре се вижда целият град в утринната мъгла.';
const paragraphs = (chapter: number, count: number) =>
  Array.from({ length: count }, (_, i) => `<p id="c${chapter}p${i}">${chapter}.${i} ${WORDS} ${WORDS} ${WORDS}</p>`).join('\n');
const chapter = (n: number, count: number, extra = '', head = ''): Item => ({
  path: `c${n}.xhtml`,
  data: xhtml(`${n}`, `<h1>Глава ${n}</h1>${extra}${paragraphs(n, count)}`, head),
});
const novel = (extra = '', head = '') => customBook({ items: [chapter(1, 40, extra, head), chapter(2, 40), chapter(3, 1)] });

const book = (page: Page) => page.frameLocator('iframe.book');
const pageOf = (page: Page) =>
  book(page).locator('html').evaluate(root => {
    const scroll = root.ownerDocument.scrollingElement!;
    return { left: scroll.scrollLeft, top: scroll.scrollTop, width: scroll.clientWidth, height: scroll.clientHeight, full: scroll.scrollWidth };
  });
/** The first paragraph with a letter on the visible page. */
const firstParagraph = (page: Page) =>
  book(page).locator('html').evaluate(root => {
    const { innerWidth: w, innerHeight: h } = root.ownerDocument.defaultView!;
    return [...root.querySelectorAll('p')].find(p => [...p.getClientRects()].some(r => r.right > 1 && r.left < w && r.bottom > 1 && r.top < h))?.id;
  });
const ready = async (page: Page) => {
  await expect(book(page).locator('h1')).toBeVisible();
  await expect(page.locator('dialog')).toBeAttached();
};
const open = async (page: Page, data: Uint8Array, appearance: Partial<Appearance> = {}, more = {}) => {
  await openInPage(page, data, { appearance, ...more });
  await ready(page);
};

test.use({ viewport: { width: 1400, height: 800 } });

test('pages: two columns, turned with the keys and with the wheel', async ({ page }) => {
  await open(page, novel());
  const first = await pageOf(page);
  expect(first.left).toBe(0);
  expect(first.full % first.width).toBe(0);
  // Two columns: some paragraph starts in the right half.
  const lefts = await book(page).locator('p').evaluateAll(all => [...new Set(all.slice(0, 10).map(p => Math.round(p.getBoundingClientRect().left)))]);
  expect(lefts.length).toBeGreaterThan(1);

  for (const [key, expected] of [['ArrowRight', 1], ['PageDown', 2], ['Space', 3], ['ArrowLeft', 2], ['PageUp', 1], ['Shift+Space', 0]] as const) {
    await page.keyboard.press(key);
    expect((await pageOf(page)).left, key).toBe(expected * first.width);
  }
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await pageOf(page)).left).toBe(first.width);
  // A stream of small steps from a touchpad is one gesture.
  await page.waitForTimeout(150);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 20);
  await expect.poll(async () => (await pageOf(page)).left).toBe(2 * first.width);
});

test('pages: text is never cut and never skipped', async ({ page }) => {
  await open(page, novel());
  const seen = new Set<string>();
  const { width, full } = await pageOf(page);
  for (let i = 0; i < full / width; i++) {
    const visible = await book(page).locator('p').evaluateAll((all, w) => {
      const rects = all.flatMap(p => [...p.getClientRects()].map(r => ({ id: p.id, r })));
      const on = rects.filter(({ r }) => r.right > 1 && r.left < w - 1);
      return { ids: on.map(({ id }) => id), whole: on.every(({ r }) => r.left >= 0 && r.right <= w) };
    }, width);
    expect(visible.whole, `page ${i}`).toBe(true);
    visible.ids.forEach(id => seen.add(id));
    if (i < full / width - 1) await page.keyboard.press('ArrowRight');
  }
  expect(seen.size).toBe(40);
  await chapterShown(page, 'Глава 1');
  await page.keyboard.press('ArrowRight');
  await chapterShown(page, 'Глава 2');
  // Back over the edge of the chapter: its last page.
  await page.keyboard.press('ArrowLeft');
  await chapterShown(page, 'Глава 1');
  await expect.poll(async () => (await pageOf(page)).left).toBe(full - width);
});

test('the same text stays in view when the window, the size and the layout change', async ({ page }) => {
  await open(page, novel());
  // With another font the pages begin elsewhere.
  await expect.poll(() => fontLoaded(page)).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const cfi = (await progress(page)).cfi;
  const id = (await firstParagraph(page))!;
  // toBeInViewport sees only the first part of a paragraph that runs over two pages.
  const visible = () =>
    expect.poll(() => book(page).locator(`#${id}`).evaluate(p => [...p.getClientRects()].some(r => r.right > 1 && r.left < p.ownerDocument.defaultView!.innerWidth && r.bottom > 1 && r.top < p.ownerDocument.defaultView!.innerHeight))).toBe(true);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  const { fraction } = await progress(page);
  await page.setViewportSize({ width: 700, height: 600 });
  await visible();
  // The progress follows the new number of pages.
  await expect.poll(async () => (await progress(page)).fraction).not.toBe(fraction);
  for (const change of [{ size: 200 }, { flow: 'scroll' }, { width: 24 }, { flow: 'pages', columns: 1, size: 90 }] as Partial<Appearance>[]) {
    await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, ...change } });
    await page.waitForTimeout(100);
    await visible();
  }
  expect((await progress(page)).cfi).toBe(cfi);
});

for (const flow of ['pages', 'scroll'] as const) {
  test(`the position is restored: ${flow}`, async ({ page }) => {
    await open(page, novel(), { flow });
    await page.keyboard.press('Control+End');
    await chapterShown(page, 'Глава 3');
    expect((await progress(page)).fraction).toBeCloseTo(1, 5);
    await page.keyboard.press('PageUp');
    await chapterShown(page, 'Глава 2');
    for (let i = 0; i < 3; i++) await page.keyboard.press('PageUp');
    await page.waitForTimeout(250);
    const id = await firstParagraph(page);
    const { cfi, fraction } = await progress(page);
    expect(fraction).toBeGreaterThan(0.4);
    expect(fraction).toBeLessThan(0.98);

    await open(page, novel(), { flow }, { position: { cfi, fraction } });
    await chapterShown(page, 'Глава 2');
    expect(await firstParagraph(page)).toBe(id);
    // A CFI from another version of the book: the fraction still leads near the place.
    await open(page, novel(), { flow }, { position: { cfi: 'epubcfi(/6/99!/4/2)', fraction } });
    await chapterShown(page, 'Глава 2');
  });
}

test('a slow font does not hold back the book, and does not move the place', async ({ page }) => {
  const loaded = () => fontLoaded(page);
  await open(page, novel());
  // On a busy computer this font can be late too, and with another font the chapter has other pages.
  await expect.poll(loaded).toBe(true);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const position = await progress(page);
  const id = await firstParagraph(page);
  await open(page, novel(), {}, { position, fontDelay: 2500 });
  await expect(page.locator('iframe.book')).not.toHaveClass(/loading/);
  expect(await loaded()).toBe(false);
  await expect.poll(loaded).toBe(true);
  await expect.poll(async () => (await progress(page)).fraction).toBe(position.fraction);
  expect(await firstParagraph(page)).toBe(id);
});

test('the book is recognized by its identifier and title, or by its content', async ({ page }) => {
  const key = async (metadata: string) => {
    await openInPage(page, customBook({ metadata, items: [chapter(1, 1)] }));
    await expect(book(page).locator('h1')).toBeVisible();
    return ((await sent(page)) as { type: string; key: string }[]).find(m => m.type === 'opened')!.key;
  };
  expect(await key('<dc:identifier id="id">urn:isbn:1</dc:identifier><dc:title>А</dc:title>')).toBe('urn:isbn:1|А');
  expect(await key('<dc:title>А</dc:title>')).toMatch(/^sha256:[0-9a-f]{64}$/);
});

test('progress shows the printed page', async ({ page }) => {
  const mark = (n: number) => `<span id="pg${n}" role="doc-pagebreak"></span>`;
  await open(page, customBook({
    items: [
      { path: 'nav.xhtml', properties: 'nav', resource: true, data: xhtml('n', '<nav epub:type="toc"><ol><li><a href="c1.xhtml">1</a></li></ol></nav><nav epub:type="page-list"><ol><li><a href="c1.xhtml#pg7">7</a></li><li><a href="c1.xhtml#pg8">8</a></li><li><a href="c2.xhtml#pg9">9</a></li></ol></nav>') },
      { path: 'c1.xhtml', data: xhtml('1', `${mark(7)}<h1>Глава 1</h1>${paragraphs(1, 30)}${mark(8)}${paragraphs(1, 30)}`) },
      { path: 'c2.xhtml', data: xhtml('2', `<h1>Глава 2</h1>${mark(9)}<p>край</p>`) },
    ],
  }));
  expect((await progress(page)).page).toBe('7');
  await page.keyboard.press('End');
  expect((await progress(page)).page).toBe('8');
  await page.keyboard.press('ArrowRight');
  await chapterShown(page, 'Глава 2');
  const last = await progress(page);
  expect(last.fraction).toBe(1);
  await page.keyboard.press('Control+Home');
  await expect.poll(async () => (await progress(page)).page).toBe('7');
});

test('text size also scales fixed sizes and keeps the proportions', async ({ page }) => {
  const head = '<style>html { font-size: 62.5% } p { font-size: 1.6rem } #px { font-size: 20px } #pt { font: 12pt/18pt Georgia, serif } #kw { font-size: large }</style>';
  const extra = '<p id="px">px</p><p id="pt">pt</p><p id="kw">kw</p><p id="st" style="font-size: 10px">st</p>';
  const sizes = () => Promise.all(['#px', '#pt', '#kw', '#st', '#c1p0'].map(id => book(page).locator(id).evaluate(e => parseFloat(getComputedStyle(e).fontSize))));
  await open(page, novel(extra, head), { size: 100 });
  expect(await sizes()).toEqual([20, 16, 18, 10, 16]);
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, size: 200 } });
  await expect.poll(sizes).toEqual([40, 32, 36, 20, 32]);
});

test('fonts: a book without fonts gets the reader’s, monospace stays', async ({ page }) => {
  const head = '<style>body { font-family: Georgia, serif } code { font-family: monospace }</style>';
  await open(page, novel('<p id="m">a <code>code</code></p>', head), { devanagari: 'tiro' });
  const family = (selector: string) => book(page).locator(selector).first().evaluate(e => getComputedStyle(e).fontFamily);
  expect(await family('#m')).toBe('"Reader Devanagari", "Reader Serif", serif');
  expect(await family('code')).toBe('monospace');
  expect(await book(page).locator('html').evaluate(r => [...r.ownerDocument.fonts].filter(f => f.status === 'loaded').map(f => `${f.family} ${f.style}`))).toContain('Reader Serif normal');
});

test('fonts: a book with fonts keeps them until the person replaces them', async ({ page }) => {
  const { wideFont } = await import('../fixtures/wideFont');
  const data = customBook({
    items: [
      chapter(1, 1, '', '<style>@font-face { font-family: Wide; src: url("w.ttf") } p { font-family: Wide, serif; line-height: 3 }</style>'),
      { path: 'w.ttf', type: 'font/ttf', data: wideFont, resource: true },
    ],
  });
  await open(page, data);
  const p = book(page).locator('p');
  // Letters that the book's font lacks come from the reader's font.
  await expect(p).toHaveCSS('font-family', 'Wide, "Reader Serif", serif');
  await expect(book(page).locator('html')).toHaveCSS('font-family', '"Reader Serif", serif');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, override: true, font: 'sans', size: 100, lineHeight: 200 } });
  await expect(p).toHaveCSS('font-family', '"Reader Sans", sans-serif');
  await expect(p).toHaveCSS('line-height', '32px');
});

test('fonts: an old Devanagari font joins its letters before य', async ({ page }) => {
  const { oldDevanagariFont } = await import('../fixtures/oldDevanagariFont');
  const head = '<style>@font-face { font-family: Old; src: url("o.ttf") } p { font-family: Old } #own { font-feature-settings: "kern" 0 } #other { font-family: serif }</style>';
  const body = '<p><span id="joined">भ्य</span></p><p><span id="whole">भय</span></p><p><span id="ra">ब्र</span></p><p id="own">भ्य<span id="other">ক্য</span></p>';
  await open(page, customBook({ items: [chapter(1, 1, body, head), { path: 'o.ttf', type: 'font/ttf', data: oldDevanagariFont, resource: true }] }), { size: 100 });
  const ems = (id: string) => book(page).locator(id).evaluate(e => e.getBoundingClientRect().width / parseFloat(getComputedStyle(e).fontSize));
  await expect.poll(() => ems('#joined')).toBeCloseTo(1.5, 1);
  expect(await ems('#whole')).toBeCloseTo(2, 1);
  expect(await ems('#ra')).toBeCloseTo(1.1, 1);
  await expect(book(page).locator('#own')).toHaveCSS('font-feature-settings', '"blwf" 0, "kern" 0, "vatu" 0');
  // Another font inside the paragraph keeps its features.
  await expect(book(page).locator('#other')).toHaveCSS('font-feature-settings', '"kern" 0');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, override: true, devanagari: 'tiro' } });
  await expect(book(page).locator('#joined')).toHaveCSS('font-feature-settings', 'normal');
  await expect(book(page).locator('#own')).toHaveCSS('font-feature-settings', '"kern" 0');
});

const COLORS = '<style>#gray { color: #999 } #navy { color: navy } #box { background: #eee; color: #333 } #pale { color: rgb(200 220 255) }</style>';
const COLORED = '<p id="gray">сиво</p><p id="navy">синьо</p><p id="pale">бледо</p><div id="box"><p id="in">кутия</p></div><p><a id="a" href="c2.xhtml">връзка</a></p>';
const THEMES = {
  'dark theme': 'class="vscode-dark" style="--vscode-editor-background: #1e1e1e; --vscode-editor-foreground: #bbb; --vscode-textLink-foreground: #3794ff"',
  'weak theme': 'class="vscode-light" style="--vscode-editor-background: #fdf6e3; --vscode-editor-foreground: #93a1a1; --vscode-textLink-foreground: #b58900"',
  'high contrast theme': 'class="vscode-high-contrast" style="--vscode-editor-background: #000; --vscode-editor-foreground: #fff; --vscode-textLink-foreground: #21a6ff"',
};
async function checkContrast(page: Page): Promise<number> {
  const pairs = await book(page).locator('p, a, h1').evaluateAll(all =>
    all.map(element => {
      let under: Element | null = element;
      while (under && /^rgba\(.*, 0\)$/.test(getComputedStyle(under).backgroundColor)) under = under.parentElement;
      return [element.id || element.localName, getComputedStyle(element).color, getComputedStyle(under!).backgroundColor] as const;
    }),
  );
  const ratios = pairs.map(([id, a, b]) => ({ id, ratio: contrast(parseColor(a)!.slice(0, 3) as unknown as Rgb, parseColor(b)!.slice(0, 3) as unknown as Rgb) }));
  for (const { id, ratio } of ratios) expect(ratio, id).toBeGreaterThanOrEqual(4.5);
  return Math.min(...ratios.map(r => r.ratio));
}
for (const palette of ['light', 'sepia', 'dark'] as const) {
  test(`contrast: ${palette} palette passes WCAG AA`, async ({ page }) => {
    await open(page, novel(COLORED, COLORS), { palette });
    await checkContrast(page);
  });
}
for (const [name, body] of Object.entries(THEMES)) {
  test(`contrast: automatic palette with a ${name}`, async ({ page }) => {
    await open(page, novel(COLORED, COLORS), {}, { body });
    const lowest = await checkContrast(page);
    if (name === 'high contrast theme') {
      expect(lowest).toBeGreaterThanOrEqual(7);
      await expect(book(page).locator('#navy')).toHaveCSS('color', 'rgb(255, 255, 255)');
    }
  });
}
test('colors that can be read stay, and come back with a lighter palette', async ({ page }) => {
  await open(page, novel(COLORED, COLORS), { palette: 'light' });
  await expect(book(page).locator('#navy')).toHaveCSS('color', 'rgb(0, 0, 128)');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, palette: 'dark' } });
  await expect(book(page).locator('#navy')).not.toHaveCSS('color', 'rgb(0, 0, 128)');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, palette: 'light' } });
  await expect(book(page).locator('#navy')).toHaveCSS('color', 'rgb(0, 0, 128)');
});

test('the options work with the keyboard and are saved', async ({ page }) => {
  await open(page, novel());
  await tell(page, { type: 'showAppearance' });
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Automatic' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('radio', { name: 'Light' })).toBeChecked();
  await dialog.getByRole('slider', { name: 'Text size' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('slider', { name: 'Text size' })).toHaveAttribute('aria-valuetext', '120%');
  await dialog.getByRole('switch', { name: 'Replace the typography of the book' }).focus();
  await page.keyboard.press('Space');
  await dialog.getByRole('radio', { name: 'Scrolling' }).focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByRole('radio', { name: 'Two' })).toBeDisabled();
  const saved = ((await sent(page)) as { type: string; appearance: Appearance }[]).filter(m => m.type === 'appearance').at(-1)!.appearance;
  expect(saved).toEqual({ ...DEFAULT_APPEARANCE, palette: 'light', size: 120, override: true, flow: 'scroll' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('iframe.book')).toBeFocused();
});

test('pages: Tab leads to a link on another page', async ({ page }) => {
  await open(page, customBook({ items: [{ path: 'c1.xhtml', data: xhtml('1', `<h1>1</h1>${paragraphs(1, 60)}<p><a id="far" href="#c1p0">далеч</a></p>${paragraphs(2, 20)}`) }] }));
  await page.keyboard.press('Tab');
  await expect(book(page).locator('#far')).toBeInViewport();
  const { left, width } = await pageOf(page);
  expect(left).toBeGreaterThan(0);
  expect(left % width).toBe(0);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await pageOf(page)).left).toBe(0);
});

test('pages: pictures, page breaks and right-to-left text', async ({ page }) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" id="tall" width="600" height="5000" viewBox="0 0 600 5000"><rect width="600" height="5000"/></svg>';
  await open(page, customBook({
    items: [
      { path: 'c1.xhtml', data: xhtml('1', `<h1 style="page-break-before: always">1</h1>${svg}<p id="next" style="page-break-before: always">нова</p>`) },
      { path: 'c2.xhtml', data: xhtml('2', `<div dir="rtl"><h1>2</h1></div>${paragraphs(2, 40)}`).replace('<body>', '<body dir="rtl">') },
    ],
  }), { columns: 1 });
  const { height, width } = await pageOf(page);
  expect((await book(page).locator('h1').boundingBox())!.y).toBeLessThan(height / 4);
  expect((await book(page).locator('#tall').boundingBox())!.height).toBeLessThanOrEqual(height);
  await expect(book(page).locator('#next')).not.toBeInViewport();
  await page.keyboard.press('End');
  await expect(book(page).locator('#next')).toBeInViewport();
  await page.keyboard.press('ArrowRight');
  await chapterShown(page, '2');
  await page.keyboard.press('ArrowLeft');
  expect((await pageOf(page)).left).toBe(-width);
});

test('a fixed layout book is shown as it is', async ({ page }) => {
  await openInPage(page, customBook({
    metadata: '<dc:identifier id="id">x</dc:identifier><dc:title>x</dc:title><meta property="rendition:layout">pre-paginated</meta>',
    items: [chapter(1, 1, '', '<style>p { position: absolute; left: 123px; font-size: 20px }</style>'), chapter(2, 1)],
  }));
  await ready(page);
  await expect(book(page).locator('p')).toHaveCSS('left', '123px');
  await expect(book(page).locator('p')).toHaveCSS('font-size', '20px');
  expect((await sent(page)) as object[]).toContainEqual({ type: 'opened', key: 'x|x', fixedLayout: true });
  await page.keyboard.press('ArrowRight');
  await chapterShown(page, 'Глава 2');
});
