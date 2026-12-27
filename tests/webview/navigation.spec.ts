import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_APPEARANCE, type Appearance } from '../../src/shared/appearance';
import { customBook, xhtml } from '../fixtures/books';
import { chapterShown, openInPage, progress, sent, tell } from './page';

const text = (n: number) => Array.from({ length: n }, (_, i) => `<p>${i} ${'Железният път към Витоша минава през стари градини. '.repeat(5)}</p>`).join('');
const NAV = `<nav epub:type="toc"><ol>
<li><a href="c1.xhtml">Начало</a></li>
<li><a href="c2.xhtml">Част първа</a><ol><li><a href="c2.xhtml#s1">Пътят</a></li><li><a href="c2.xhtml#s2">Планината</a><ol><li><a href="c2.xhtml#s3">Върхът</a></li></ol></li></ol></li>
<li><span>Приложения</span><ol><li><a href="c3.xhtml">Бележки</a></li></ol></li></ol></nav>`;

const NOTES = `<h1>Начало</h1>
<p id="p">Дума<a id="r1" epub:type="noteref" href="#n1">1</a>, дума<a id="r2" role="doc-noteref" href="c3.xhtml#e2">2</a>,
дума<sup><a id="r3" href="c3.xhtml#e3">[3]</a></sup>, дума<a id="r4" href="#n4"><sup>*</sup></a>, дума<a id="r5" class="up" href="c3.xhtml#mark">५</a>,
<a id="plain" href="c3.xhtml#e3">виж бележка 3</a>, x<sup><a id="chapter" href="c2.xhtml#s1">2</a></sup>.</p>
<aside id="n1" epub:type="footnote"><p>Скрита <i>бележка</i>.</p></aside>
<div class="notes"><p id="n4"><a id="back" href="#r4"><sup>*</sup></a> Звездна бележка.</p></div>`;
const ENDNOTES = `<h1>Бележки</h1><ol><li id="e1">Първа</li><li id="e2" lang="sa">धर्मः <a href="c1.xhtml#r2">↩</a></li><li id="e3">Трета, <a id="on" href="c2.xhtml#s2">виж планината</a> и <a id="web" href="https://example.org/">мрежата</a>.</li></ol><p><a id="mark"></a>५ Пета бележка.</p>`;

const novel = () =>
  customBook({
    items: [
      { path: 'nav.xhtml', properties: 'nav', resource: true, data: xhtml('n', NAV) },
      { path: 'c1.xhtml', data: xhtml('1', NOTES, '<style>.up { vertical-align: super } .notes { border-top: 1px solid } .notes p { color: rgb(120, 0, 0) }</style>') },
      { path: 'c2.xhtml', data: xhtml('2', `<h1>Част първа</h1>${text(12)}<h2 id="s1">Пътят</h2>${text(12)}<h2 id="s2">Планината</h2>${text(12)}<h3 id="s3">Върхът</h3>${text(12)}`) },
      { path: 'c3.xhtml', data: xhtml('3', ENDNOTES) },
    ],
  });

const book = (page: Page) => page.frameLocator('iframe.book');
const note = (page: Page) => page.frameLocator('.note iframe');
const popup = (page: Page) => page.locator('.note');
const said = (page: Page) => page.locator('.announcer');
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true });
async function open(page: Page, appearance: Partial<Appearance> = {}): Promise<void> {
  await openInPage(page, novel(), { appearance });
  await expect(page.locator('dialog')).toBeAttached();
}
test.use({ viewport: { width: 1300, height: 800 } });

test('contents: a tree with the keyboard of WAI-ARIA', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('tree')).toBeHidden();
  await tell(page, { type: 'toggleContents' });
  await expect(page.getByRole('tree', { name: 'Contents' })).toBeVisible();
  await expect(item(page, 'Начало')).toBeFocused();
  await expect(item(page, 'Начало')).toHaveAttribute('aria-current', 'location');
  await expect(item(page, 'Пътят')).toBeHidden();
  const press = async (key: string, focused: string) => {
    await page.keyboard.press(key);
    await expect(item(page, focused), key).toBeFocused();
  };
  await press('ArrowDown', 'Част първа');
  await press('ArrowRight', 'Част първа');
  await expect(item(page, 'Част първа')).toHaveAttribute('aria-expanded', 'true');
  await press('ArrowRight', 'Пътят');
  await press('End', 'Приложения');
  await press('Home', 'Начало');
  // Playwright has no Cyrillic keys.
  await page.locator(':focus').dispatchEvent('keydown', { key: 'п', bubbles: true });
  await expect(item(page, 'Пътят')).toBeFocused();
  await press('ArrowLeft', 'Част първа');
  await press('ArrowLeft', 'Част първа');
  await expect(item(page, 'Пътят')).toBeHidden();
  await press('*', 'Част първа');
  await expect(item(page, 'Бележки')).toBeVisible();
  // An entry without a link only opens and closes.
  await press('End', 'Бележки');
  await press('ArrowUp', 'Приложения');
  await page.keyboard.press('Enter');
  await expect(item(page, 'Бележки')).toBeHidden();
  expect(await page.locator('[role=treeitem][tabindex="0"]').count()).toBe(1);

  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(book(page).locator('h1')).toHaveText('Част първа');
  await expect(page.locator('iframe.book')).toBeFocused();
});

for (const flow of ['pages', 'scroll'] as const) {
  test(`contents: follows the reading and leads to a place: ${flow}`, async ({ page }) => {
    await open(page, { flow });
    await tell(page, { type: 'toggleContents' });
    await item(page, 'Част първа').locator('.marker').first().click();
    await item(page, 'Планината').locator('.row').first().click();
    await expect(book(page).locator('#s2')).toBeInViewport();
    await expect(item(page, 'Планината')).toHaveAttribute('aria-current', 'location');
    expect((await progress(page)).chapter).toBe('Планината');
    // The branch with the current entry opens by itself.
    await page.keyboard.press('Control+End');
    await expect(item(page, 'Бележки')).toHaveAttribute('aria-current', 'location');
    await expect(item(page, 'Бележки')).toBeVisible();
    await page.keyboard.press('PageUp');
    await expect(item(page, 'Върхът')).toHaveAttribute('aria-current', 'location');
    await expect(page.locator('[aria-current]')).toHaveCount(1);
  });
}

test('contents: covers the book in a narrow editor and closes after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 700 });
  await open(page);
  const width = () => page.locator('.stage').evaluate(e => e.clientWidth);
  await tell(page, { type: 'toggleContents' });
  expect(await width()).toBe(500);
  await item(page, 'Част първа').locator('.row').first().click();
  await expect(page.getByRole('tree')).toBeHidden();
  await expect(book(page).locator('h1')).toHaveText('Част първа');
  await tell(page, { type: 'toggleContents' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tree')).toBeHidden();
  await expect(page.locator('iframe.book')).toBeFocused();
});

test('notes: marked references, superscript numbers and notes in other chapters', async ({ page }) => {
  await open(page);
  await expect(book(page).locator('#n1')).toBeHidden();
  const cases: [string, string, string][] = [
    ['#r1', 'Скрита бележка.', '1'],
    ['#r2', 'धर्मः', '2'],
    ['#r3', 'Трета, виж планината и мрежата.', '3'],
    ['#r4', '* Звездна бележка.', '*'],
    ['#r5', '५ Пета бележка.', '५'],
  ];
  for (const [reference, content, label] of cases) {
    await book(page).locator(reference).click();
    await expect(note(page).locator('body'), reference).toHaveText(content);
    await expect(note(page).locator('body > *').first()).toBeVisible();
    await expect(page.locator('.note iframe')).toHaveAttribute('title', `Note ${label}`);
    await expect(page.locator('.note iframe')).toBeFocused();
    await expect(said(page)).toContainText(`Note ${label}. `);
    await expect(book(page).locator('h1')).toHaveText('Начало');
    await page.keyboard.press('Escape');
    await expect(popup(page)).toBeHidden();
    await expect(book(page).locator(reference)).toBeFocused();
  }
  // The number of a note in a list and the styles of the book stay.
  await book(page).locator('#r3').click();
  await expect(note(page).locator('li')).toHaveAttribute('value', '3');
  await page.mouse.click(1000, 700);
  await expect(popup(page)).toBeHidden();
  await book(page).locator('#r4').click();
  await expect(note(page).locator('#n4')).toHaveCSS('color', 'rgb(120, 0, 0)');
  await expect(note(page).locator('#n4')).toBeVisible();
  // A note stays inside the page.
  const box = (await popup(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(800);
});

test('notes: ordinary links, links back and links to chapters are followed', async ({ page }) => {
  await open(page);
  await book(page).locator('#back').click();
  await expect(popup(page)).toBeHidden();
  await chapterShown(page, 'Начало');
  await book(page).locator('#chapter').click();
  await chapterShown(page, 'Част първа');
  await expect(popup(page)).toBeHidden();
  await page.keyboard.press('Control+Home');
  await book(page).locator('#plain').click();
  await chapterShown(page, 'Бележки');
  await expect(popup(page)).toBeHidden();
});

test('notes: links in a note, and the note in its place', async ({ page }) => {
  await open(page);
  await book(page).locator('#r3').click();
  // The buttons come when the note is in its place. Before that the click would meet the book.
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
  await note(page).locator('#web').click();
  expect(await sent(page)).toContainEqual({ type: 'openExternal', url: 'https://example.org/' });
  await note(page).locator('#on').click();
  await expect(popup(page)).toBeHidden();
  await expect(book(page).locator('#s2')).toBeInViewport();

  await chapterShown(page, 'Част първа');
  await page.keyboard.press('Control+Home');
  await chapterShown(page, 'Начало');
  await book(page).locator('#r3').click();
  await page.getByRole('button', { name: 'Show in the book' }).click();
  await expect(book(page).locator('#e3')).toBeInViewport();
  await chapterShown(page, 'Бележки');
  // A hidden note has no place in the text.
  await page.keyboard.press('Control+Home');
  await chapterShown(page, 'Начало');
  await book(page).locator('#r1').click();
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show in the book' })).toHaveCount(0);
});

test('screen readers hear the new place after a turn, and only new chapters while scrolling', async ({ page }) => {
  await open(page);
  await expect(page.locator('[aria-live], [role=status]')).toHaveCount(1);
  await expect(said(page)).toHaveText('');
  await page.keyboard.press('ArrowRight');
  await expect(said(page)).toHaveText(/^Част първа, \d+%$/);
  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, size: 150 }, announce: true });
  await expect(said(page)).toHaveText('Text size 150%');

  await tell(page, { type: 'appearance', appearance: { ...DEFAULT_APPEARANCE, flow: 'scroll' } });
  await page.waitForTimeout(400);
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(500);
  await expect(said(page)).toHaveText('Text size 150%');
  await page.mouse.wheel(0, 2500);
  await expect(said(page)).toHaveText('Пътят');
});

test('dark palette: plain text is as bright as the palette, colored text keeps its hue', async ({ page }) => {
  const body = '<h1>1</h1><p id="ink" style="color: #2a2420">текст</p><p id="gray" style="color: #777">сиво</p><p id="wine" style="color: #5a2010">вино</p>';
  await openInPage(page, customBook({ items: [{ path: 'c1.xhtml', data: xhtml('1', body) }] }), { appearance: { palette: 'dark' } });
  await expect(book(page).locator('#ink')).toHaveCSS('color', 'rgb(214, 211, 205)');
  await expect(book(page).locator('#gray')).not.toHaveCSS('color', 'rgb(214, 211, 205)');
  const [r = 0, g = 0] = (await book(page).locator('#wine').evaluate(e => getComputedStyle(e).color)).match(/\d+/g)!.map(Number);
  expect(r - g).toBeGreaterThan(20);
});

test('the keys work when VS Code focuses the page and not the book', async ({ page }) => {
  await open(page);
  await expect(page.locator('iframe.book')).toBeFocused();
  await page.evaluate(() => window.focus());
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await progress(page)).chapter).not.toBe('Начало');
  // And the next time that the page gets the focus, the book has it too.
  await page.evaluate(() => {
    window.focus();
    window.dispatchEvent(new Event('focus'));
  });
  expect(await book(page).locator('html').evaluate(() => document.hasFocus())).toBe(true);
});

test('the note leaves out the line above the list of notes', async ({ page }) => {
  await open(page);
  await book(page).locator('#r4').click();
  await expect(note(page).locator('.notes')).toHaveCSS('border-top-width', '0px');
});

test('the contents and the options keep the focus when VS Code takes it back after a click', async ({ page }) => {
  await open(page);
  // What VS Code does after a click on a button in its title bar.
  const takeBack = () =>
    page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      window.dispatchEvent(new Event('focus'));
    });
  await tell(page, { type: 'toggleContents' });
  await expect(item(page, 'Начало')).toBeFocused();
  await takeBack();
  await expect(item(page, 'Начало')).toBeFocused();
  await page.keyboard.press('Escape');
  await tell(page, { type: 'showAppearance' });
  await expect(page.locator('dialog :focus')).toBeAttached();
  await takeBack();
  await expect(page.locator('dialog :focus')).toBeAttached();
});
