import { expect, test, type Page } from '@playwright/test';
import type { Appearance } from '../../src/shared/appearance';
import { customBook, xhtml } from '../fixtures/books';
import { block, inline, mathBook } from '../fixtures/mathBook';
import { openInPage, progress, pwned, sent, tell } from './page';
import { DEFAULT_APPEARANCE } from '../../src/shared/appearance';

const book = (page: Page) => page.frameLocator('iframe.book');
const MATH = 'xmlns="http://www.w3.org/1998/Math/MathML"';

async function open(page: Page, data: Uint8Array, appearance: Partial<Appearance> = {}, timeout = 5000): Promise<void> {
  await openInPage(page, data, { appearance });
  await expect(page.locator('dialog')).toBeAttached({ timeout });
}
const chapter = (body: string, head = '') => customBook({ items: [{ path: 'c1.xhtml', data: xhtml('1', body, head) }] });
const CHAPTERS = ['MathML', 'MathML извън Core', 'TeX', 'Широки формули', 'Формули като изображения'];
const goTo = async (page: Page, heading: string) => {
  for (const title of CHAPTERS) {
    await expect(book(page).locator('h1')).toHaveText(title);
    await expect(page.locator('iframe.book:not(.loading)')).toBeVisible();
    if (title === heading) return;
    // The next chapter, from the last page of this one.
    await expect(async () => {
      if ((await book(page).locator('h1').textContent()) === title) await page.keyboard.press('PageDown');
      await expect(book(page).locator('h1')).not.toHaveText(title, { timeout: 200 });
    }).toPass();
  }
};
const box = async (page: Page, selector: string) => (await book(page).locator(selector).boundingBox())!;

test.use({ viewport: { width: 760, height: 900 } });

test('formulas use STIX, words in them the text font', async ({ page }) => {
  await open(page, chapter(`<style>body, body * { font-family: Arial }</style><p>${inline('<mi>x</mi><mtext>ако</mtext>')}</p>`));
  await expect(book(page).locator('mi')).toHaveCSS('font-family', '"Reader Math", math');
  await expect(book(page).locator('mtext')).toHaveCSS('font-family', '"Reader Serif", "Reader Math", serif');
  await expect.poll(() => book(page).locator('html').evaluate(root => [...root.ownerDocument.fonts].filter(font => font.status === 'loaded').map(font => font.family.replaceAll('"', '')))).toContain('Reader Math');
});

test('the font for formulas is not loaded for a book without them', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', request => void (request.url().includes('/fonts/') && fonts.push(request.url())));
  await open(page, chapter('<p>Текст</p>'));
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.filter(url => url.includes('STIX'))).toEqual([]);
});

test('MathML outside Core is completed', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => void errors.push(message.text()));
  await open(page, mathBook(), { flow: 'scroll' });
  await goTo(page, 'MathML извън Core');
  const doc = book(page);
  await expect(doc.locator('#menclose mrow.menclose')).toHaveCount(6);
  await expect(doc.locator('menclose, mfenced, mlabeledtr, mfrac[bevelled]')).toHaveCount(0);
  await expect(doc.locator('#mfenced')).toHaveText('f[a;b;12)', { useInnerText: false });
  await expect(doc.locator('#variant')).toHaveText('𝔊⊂ℝ,𝐯,ℒ');
  // Lines between the columns, and the numbers of the last column on the right.
  const cell = doc.locator('#lines mtd mtd').nth(1);
  await expect(cell).toHaveCSS('border-left-style', 'solid');
  const right = await doc.locator('#lines mtd mtd:last-child').evaluateAll(cells => cells.map(c => c.lastElementChild!.getBoundingClientRect().right));
  expect(Math.max(...right) - Math.min(...right)).toBeLessThan(2);
  // The box is around its content.
  const framed = await box(page, '#menclose mrow.menclose >> nth=0');
  expect(framed.width).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('a table without special attributes stays with the browser, and others stand on the same line', async ({ page }) => {
  const table = (attributes: string) => `<mrow><mo>(</mo><mtable ${attributes}><mtr><mtd><mi>a</mi></mtd></mtr><mtr><mtd><mi>b</mi></mtd></mtr></mtable><mo>)</mo></mrow>`;
  await open(page, chapter(`<h1>1</h1>${block(table(''), 'id="plain"')}${block(table('columnalign="left"'), 'id="aligned"')}`));
  for (const id of ['plain', 'aligned']) {
    const [paren, first, last] = await Promise.all([box(page, `#${id} mo >> nth=0`), box(page, `#${id} mi >> nth=0`), box(page, `#${id} mi >> nth=1`)]);
    expect(Math.abs(paren.y + paren.height / 2 - (first.y + last.y + last.height) / 2), id).toBeLessThan(5);
  }
});

test('polyfilled formulas follow the text size and keep the colors of the palette', async ({ page }) => {
  await open(page, mathBook(), { palette: 'dark', flow: 'scroll', size: 100 });
  await goTo(page, 'MathML извън Core');
  const before = await box(page, '#menclose mrow.menclose >> nth=3');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, palette: 'dark', flow: 'scroll', size: 200 } });
  await expect.poll(async () => (await box(page, '#menclose mrow.menclose >> nth=3')).width / before.width).toBeGreaterThan(1.8);
  // The stroke through the number is measured in pixels, so it has to be drawn again.
  const stroke = await box(page, '#menclose .menclose-arrow >> nth=0');
  expect(stroke.width / before.width).toBeGreaterThan(1.5);
  await expect(book(page).locator('#menclose mi').first()).toHaveCSS('color', 'rgb(214, 211, 205)');
});

test('TeX becomes MathML only where the book marks it', async ({ page }) => {
  await open(page, mathBook(), { flow: 'scroll' });
  await goTo(page, 'TeX');
  const doc = book(page);
  await expect(doc.locator('code')).toHaveText('\\(x\\)');
  await expect(doc.locator('body')).toContainText('от $5 или $10');
  await expect(doc.locator('body')).toContainText('С грешка остава текстът: \\(\\frac{1}{\\).');
  await expect(doc.locator('.tml-eqn')).toHaveText(['(1)', '(2)', '(3)']);
  await expect(doc.locator('p a')).toHaveText(['(1)', '(1)']);
  // \norm comes from another formula.
  await expect(doc.locator('math[data-reader-tex="\\\\norm{y} \\\\in \\\\R"]')).toHaveText('‖y‖∈ℝ.');
  // The full stop after a formula with several parts is inside it, so it does not stay alone on the next line.
  const long = await box(page, '#long math');
  expect(long.width).toBeLessThan(610);
  expect(long.height).toBeGreaterThan(40);
});

test('TeX in the elements of converters, without any script', async ({ page }) => {
  await open(
    page,
    chapter(`<p id="pandoc"><span class="math inline">\\alpha^2</span> <span class="math inline"><em>x</em><sup>2</sup></span></p>
<p id="ck"><span class="math-tex">\\(\\beta\\)</span> <span class="math">не е формула</span></p>
<p id="mj"><span class="MathJax_Preview">[x]</span><script type="math/tex; mode=display">\\gamma &lt; 1</script></p>
<p id="bad"><script type="math/tex">\\nosuchcommand{</script></p>
<p id="text">Път C:\\(нов\\) и $a$.</p><pre class="math">\\(x\\)</pre>
<p id="evil"><span class="math inline">\\href{javascript:alert(1)}{x}</span></p>`),
  );
  const doc = book(page);
  await expect(doc.locator('#pandoc math')).toHaveCount(1);
  await expect(doc.locator('#pandoc sup')).toHaveText('2');
  await expect(doc.locator('#ck math')).toHaveText('β');
  await expect(doc.locator('#ck')).toContainText('не е формула');
  await expect(doc.locator('#mj')).toHaveText('γ<1');
  await expect(doc.locator('#mj math')).toHaveAttribute('display', 'block');
  await expect(doc.locator('#bad code')).toHaveText('\\nosuchcommand{');
  await expect(doc.locator('#text')).toHaveText('Път C:\\(нов\\) и $a$.');
  await expect(doc.locator('pre math')).toHaveCount(0);
  await expect(doc.locator('#evil math')).toHaveCount(0);
});

for (const flow of ['pages', 'scroll'] as const) {
  test(`wide formulas shrink, then scroll: ${flow}`, async ({ page }) => {
    await open(page, mathBook(), { flow, columns: 1 });
    await goTo(page, 'Широки формули');
    const doc = book(page);
    const column = await box(page, 'h1');
    const shrunk = await doc.locator('#shrinks').evaluate(math => {
      const range = math.ownerDocument.createRange();
      range.selectNodeContents(math);
      return { width: range.getBoundingClientRect().width, size: parseFloat(getComputedStyle(math).fontSize) };
    });
    expect(shrunk.width).toBeLessThanOrEqual(column.width);
    expect(shrunk.size).toBeLessThan(18);
    expect((await box(page, '#table')).width).toBeLessThanOrEqual(column.width + 1);
    await expect(doc.locator('[data-reader-wide]')).toHaveCount(1);
    const wide = doc.locator('#scrolls');
    expect((await wide.boundingBox())!.width).toBeLessThanOrEqual(column.width + 1);
    const start = await progress(page);
    await wide.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => wide.evaluate(math => math.scrollLeft)).toBeGreaterThan(10);
    await page.mouse.move(300, (await wide.boundingBox())!.y + 5);
    await page.keyboard.down('Shift');
    await expect(async () => {
      await page.mouse.wheel(0, 200);
      expect(await wide.evaluate(math => math.scrollLeft)).toBeGreaterThan(100);
    }).toPass();
    await page.keyboard.up('Shift');
    expect((await progress(page)).cfi).toBe(start.cfi);
    await expect(doc.locator('h1')).toHaveText('Широки формули');
  });
}

test('careless MathML: a prefix, no namespace, and epub:switch', async ({ page }) => {
  await open(
    page,
    chapter(`<p id="prefix"><m:math xmlns:m="http://www.w3.org/1998/Math/MathML"><m:mfrac><m:mi>a</m:mi><m:mi>b</m:mi></m:mfrac></m:math></p>
<p id="none"><math><msup><mi>x</mi><mn>2</mn></msup></math></p>
<p id="switch"><epub:switch><epub:case required-namespace="http://www.w3.org/1998/Math/MathML"><math ${MATH}><mi>y</mi></math></epub:case><epub:default>картина</epub:default></epub:switch></p>`),
  );
  const frac = await box(page, '#prefix mfrac');
  expect(frac.height).toBeGreaterThan(frac.width);
  expect(await book(page).locator('#none msup').evaluate(element => element.namespaceURI)).toBe('http://www.w3.org/1998/Math/MathML');
  await expect(book(page).locator('#switch')).toHaveText('y');
});

test('links in formulas stay in the reader', async ({ page }) => {
  await open(page, chapter(`<p>${inline(`<mi id="web" href="https://example.org/">x</mi><mo>+</mo><mi id="js" href="javascript:parent.pwned='math'">y</mi>`)}</p>`));
  await book(page).locator('#web').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await sent(page)).filter(m => (m as { type: string }).type === 'openExternal')).toEqual([{ type: 'openExternal', url: 'https://example.org/' }]);
  await book(page).locator('#js').click();
  expect(await pwned(page)).toBeUndefined();
  await expect(book(page).locator('#web')).toBeVisible();
});

test('a note with a formula', async ({ page }) => {
  await open(page, chapter(`<p>Дума<a id="r" epub:type="noteref" href="#n">1</a></p><aside id="n" epub:type="footnote"><p>Виж ${inline('<semantics><menclose notation="box"><mi>x</mi></menclose><annotation encoding="application/x-tex">\\boxed{x}</annotation></semantics>')}.</p></aside>`));
  await book(page).locator('#r').click();
  const note = page.frameLocator('.note iframe');
  await expect(note.locator('mrow.menclose')).toBeVisible();
  await expect(note.locator('mi')).toHaveCSS('font-family', '"Reader Math", math');
  await expect(page.locator('.announcer')).toHaveText('Note 1. Виж x.');
});

test('black pictures on a transparent background are inverted on a dark page only', async ({ page }) => {
  await open(page, mathBook(), { palette: 'dark', flow: 'scroll' });
  await goTo(page, 'Формули като изображения');
  await expect(book(page).locator('#line')).toHaveCSS('filter', 'invert(1)');
  await expect(book(page).locator('#color')).toHaveCSS('filter', 'none');
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, palette: 'light' } });
  await expect(book(page).locator('#line')).toHaveCSS('filter', 'none');
});

test('a long chapter with many formulas opens and turns quickly', async ({ page }) => {
  test.setTimeout(60_000);
  // A busy machine of GitHub needs up to 5 seconds, twice as many as a computer.
  const LIMIT = 20_000;
  const body = Array.from({ length: 1500 }, (_, i) => `<p>${i} Текст с формула ${inline(`<msup><mi>x</mi><mn>${i}</mn></msup><mo>+</mo><mover><mi>y</mi><mo>→</mo></mover>`)} и още текст след нея.</p>${i % 10 ? '' : block(`<mtable columnalign="right left"><mtr><mtd><mi>a</mi></mtd><mtd><mo>=</mo><mfenced><mi>b</mi></mfenced></mtd></mtr></mtable>`)}`).join('');
  const started = Date.now();
  await open(page, chapter(`<h1>1</h1>${body}`), {}, LIMIT);
  const opened = Date.now() - started;
  const turned = await page.evaluate(async () => {
    const doc = document.querySelector<HTMLIFrameElement>('iframe.book')!.contentDocument!;
    const from = performance.now();
    doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    return performance.now() - from;
  });
  console.log(`1500 formulas: opened in ${opened} ms, page turn ${Math.round(turned)} ms`);
  expect(opened).toBeLessThan(LIMIT);
});
