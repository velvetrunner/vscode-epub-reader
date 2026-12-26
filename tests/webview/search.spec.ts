import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import type { Appearance } from '../../src/shared/appearance';
import { customBook, xhtml } from '../fixtures/books';
import { block } from '../fixtures/mathBook';
import { openInPage, progress, tell } from './page';

const filler = (n: number) => Array.from({ length: n }, (_, i) => `<p>${i} ${'Стари градини и тихи улици. '.repeat(8)}</p>`).join('');
const NAV = `<nav epub:type="toc"><ol><li><a href="c1.xhtml">Начало</a></li><li><a href="c2.xhtml">Гора</a><ol><li><a href="c2.xhtml#s2">Планина</a></li></ol></li><li><a href="c3.xhtml">गीता</a></li></ol></nav>`;
const novel = () =>
  customBook({
    items: [
      { path: 'nav.xhtml', properties: 'nav', resource: true, data: xhtml('n', NAV) },
      {
        path: 'c1.xhtml',
        data: xhtml(
          '1',
          `<h1>Начало</h1><p id="p">Железният <i>пъ</i><b>т</b> към Витоша<a id="r" epub:type="noteref" href="#n">1</a>.</p><script>път</script>
${filler(20)}<p>Мои и мой.</p>${block('<mi>път</mi>')}<aside id="n" epub:type="footnote"><p>Пътник по ПЪТЯ.</p></aside>`,
        ),
      },
      { path: 'c2.xhtml', data: xhtml('2', `<h1>Гора</h1>${filler(20)}<p id="a">Път през гората.</p><h2 id="s2">Планина</h2>${filler(20)}<p id="b">Последен път.</p>${filler(10)}`) },
      { path: 'c3.xhtml', data: xhtml('3', '<h1>गीता</h1><p lang="sa" id="v">धर्म॑क्षे\u200Dत्रे कुरुक्षेत्रे</p>') },
    ],
  });

const book = (page: Page) => page.frameLocator('iframe.book');
const field = (page: Page) => page.getByRole('searchbox', { name: 'Search the whole book' });
const options = (page: Page) => page.getByRole('option');
const said = (page: Page) => page.locator('.announcer');
const marks = (frame: FrameLocator) =>
  frame.locator('html').evaluate(() => {
    const read = (name: string) => [...(CSS.highlights.get(name) ?? [])].map(String);
    return { all: read('reader-match'), current: read('reader-current') };
  });
async function open(page: Page, appearance: Partial<Appearance> = {}, state = ''): Promise<void> {
  await openInPage(page, novel(), { appearance, state });
  await expect(page.locator('dialog')).toBeAttached();
}
async function search(page: Page, query: string, count: string): Promise<void> {
  await tell(page, { type: 'showSearch' });
  await expect(field(page)).toBeFocused();
  await field(page).fill(query);
  await expect(said(page)).toHaveText(count);
}
test.use({ viewport: { width: 1300, height: 800 } });

for (const flow of ['pages', 'scroll'] as const) {
  test(`search: finds in every chapter, leads to the place and marks it: ${flow}`, async ({ page }) => {
    await open(page, { flow });
    await search(page, 'път', 'Results: 5');
    await expect(page.getByRole('group')).toHaveCount(4 - 1);
    await expect(options(page).first()).toHaveText('Железният път към Витоша1.');
    await expect(options(page).first().locator('mark')).toHaveText('път');
    expect((await marks(book(page))).all).toEqual(['път', 'Път', 'ПЪТ']);

    // Enter goes through the results and the focus stays in the field.
    await page.keyboard.press('Enter');
    await expect(said(page)).toHaveText(/^Result 1 of 5, Начало, \d+%$/);
    await expect(field(page)).toBeFocused();
    expect((await marks(book(page))).current).toEqual(['път']);
    await page.getByRole('option', { name: 'Последен път.' }).click();
    await expect(page.locator('iframe.book')).toBeFocused();
    await expect(book(page).locator('#b')).toBeInViewport({ ratio: 1 });
    await expect.poll(() => marks(book(page))).toEqual({ all: ['Път'], current: ['път'] });
    expect((await progress(page)).chapter).toBe('Планина');
    if (flow === 'scroll') expect((await book(page).locator('#b').boundingBox())!.y).toBeGreaterThan(200);

    await tell(page, { type: 'previousResult' });
    await expect(book(page).locator('#a')).toBeInViewport();
    await expect(said(page)).toHaveText(/^Result 4 of 5, Гора/);
    await expect(page.locator('.count')).toHaveText('Result 4 of 5');
    await expect(page.locator('iframe.book')).toBeFocused();

    // Escape removes the marks and closes the panel.
    await tell(page, { type: 'showSearch' });
    await page.keyboard.press('Escape');
    await expect(field(page)).toBeHidden();
    await expect(page.locator('iframe.book')).toBeFocused();
    expect(await marks(book(page))).toEqual({ all: [], current: [] });
    // F3 goes on from there.
    await tell(page, { type: 'nextResult' });
    await expect(book(page).locator('#b')).toBeInViewport();
    await expect.poll(async () => (await marks(book(page))).current).toEqual(['път']);
  });
}

test('search: a result in a hidden footnote opens the note', async ({ page }) => {
  await open(page);
  await search(page, 'път', 'Results: 5');
  await page.getByRole('option', { name: 'Пътник по ПЪТЯ.' }).nth(1).click();
  const note = page.frameLocator('.note iframe');
  await expect(note.locator('body')).toHaveText('Пътник по ПЪТЯ.');
  await expect.poll(() => marks(note)).toEqual({ all: ['Път'], current: ['ПЪТ'] });
  await expect(book(page).locator('#r')).toBeInViewport();
  await tell(page, { type: 'nextResult' });
  await expect(page.locator('.note')).toBeHidden();
  await expect(book(page).locator('#a')).toBeInViewport();
});

test('search: aksharas, accents and joiners', async ({ page }) => {
  await open(page);
  await search(page, 'धर्मक्षेत्रे', 'Results: 1');
  await expect(options(page)).toHaveAttribute('lang', 'sa');
  await page.keyboard.press('Enter');
  await expect(book(page).locator('#v')).toBeInViewport();
  await expect.poll(async () => (await marks(book(page))).current).toEqual(['धर्म॑क्षे\u200Dत्रे']);
  await search(page, 'धर्मक्', 'Nothing found');
  await search(page, 'мои', 'Results: 1');
});

test('search: the list with the keyboard', async ({ page }) => {
  await open(page);
  await search(page, 'път', 'Results: 5');
  await page.keyboard.press('ArrowDown');
  await expect(options(page).nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(options(page).nth(4)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(options(page).nth(3)).toBeFocused();
  expect(await page.locator('[role=option][tabindex="0"]').count()).toBe(1);
  await page.keyboard.press('Enter');
  await expect(options(page).nth(3)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('iframe.book')).toBeFocused();
  await expect(book(page).locator('#a')).toBeInViewport();
});

test('search: shares its place with the contents and closes over the book in a narrow editor', async ({ page }) => {
  await open(page);
  await tell(page, { type: 'toggleContents' });
  await search(page, 'път', 'Results: 5');
  await expect(page.getByRole('tree')).toBeHidden();
  await tell(page, { type: 'toggleContents' });
  await expect(field(page)).toBeHidden();
  await expect(page.getByRole('treeitem').first()).toBeFocused();
  await page.setViewportSize({ width: 500, height: 700 });
  await tell(page, { type: 'showSearch' });
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeHidden();
  await expect(page.locator('iframe.book')).toBeFocused();
  await expect.poll(async () => (await marks(book(page))).current).toEqual(['път']);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await marks(book(page))).all).toEqual([]);
});

test('search: takes the selected text, and Enter does not wait for the pause in the typing', async ({ page }) => {
  await open(page);
  await book(page).locator('#p i').evaluate(e => getSelection()!.selectAllChildren(e.parentElement!.querySelector('b')!));
  await tell(page, { type: 'showSearch' });
  await expect(field(page)).toHaveValue('т');
  await field(page).fill('последен');
  await page.keyboard.press('Enter');
  await expect(book(page).locator('#b')).toBeInViewport();
});

test('search: comes back with a hidden tab, without a message', async ({ page }) => {
  await open(page, {}, JSON.stringify({ search: 'път' }));
  await expect(options(page)).toHaveCount(5);
  await expect(page.locator('iframe.book')).toBeFocused();
  await expect(said(page)).toBeEmpty();
});

test('search: a large book', async ({ page }) => {
  const words = 'Железният път към Витоша минава през стари градини и धर्मक्षेत्रे कुरुक्षेत्रे समवेता युयुत्सवः. ';
  const chapter = xhtml('c', Array.from({ length: 1000 }, () => `<p>${words.repeat(3)}</p>`).join(''));
  await openInPage(page, customBook({ items: Array.from({ length: 30 }, (_, i) => ({ path: `c${i}.xhtml`, data: chapter })) }));
  await expect(page.locator('dialog')).toBeAttached();
  await tell(page, { type: 'showSearch' });
  const time = async (query: string, text: string) => {
    const start = Date.now();
    await field(page).fill(query);
    await expect(page.locator('.count')).toHaveText(text, { timeout: 60_000 });
    return Date.now() - start;
  };
  // The first search reads the whole book: 9 million letters.
  const first = await time('липсва', 'Nothing found');
  const second = await time('няма го', 'Nothing found');
  const many = await time('क्षेत्रे', 'The first 1000 results');
  console.log({ first, second, many });
  expect(second).toBeLessThan(3000);
});
