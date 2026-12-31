import { expect, type Frame, type Locator, type Page } from '@playwright/test';

/** Finds the book's frame: VS Code nests the webview page two frames deep, and the book is one deeper. */
export async function bookFrame(window: Page, heading = 'Глава първа'): Promise<Frame> {
  let found: Frame | undefined;
  await expect
    .poll(
      async () => {
        for (const frame of window.frames()) {
          if (!frame.url().startsWith('blob:')) continue;
          if (await frame.locator('h1', { hasText: heading }).count().catch(() => 0)) found = frame;
        }
        return !!found;
      },
      { timeout: 40_000, message: 'the book frame appears' },
    )
    .toBe(true);
  return found!;
}

/**
 * Waits until VS Code knows the extension. On the first start with a new profile the files are listed earlier,
 * and a book opened then goes to the text editor.
 */
export async function extensionReady(window: Page): Promise<void> {
  const input = window.locator('.quick-input-widget input[type="text"]');
  await expect(async () => {
    await window.keyboard.press('F1');
    await input.fill('>EPUB: Open', { timeout: 1000 });
    await expect(window.getByRole('option', { name: /EPUB: Open EPUB File/ }).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 40_000 });
  await window.keyboard.press('Escape');
  await expect(window.locator('.quick-input-widget')).toBeHidden();
}

/** A menu ignores the mouse button for a moment after it appears. */
async function choose(item: Locator): Promise<void> {
  await expect(async () => {
    if (await item.isVisible()) await item.click({ timeout: 1000 });
    await expect(item).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

/** The context menu of the book copies the selected text, and appears only when there is some. */
export async function copyFromMenu(window: Page): Promise<void> {
  const text = (await bookFrame(window)).locator('#styled');
  const item = window.getByRole('menuitem', { name: 'Copy', exact: true });
  await text.click();
  await text.click({ button: 'right' });
  // Nothing should appear, so there is nothing to wait for.
  await window.waitForTimeout(500);
  await expect(window.getByRole('menuitem', { name: /Copy|Paste/ })).toBeHidden();
  await text.click({ clickCount: 3 });
  await text.click({ button: 'right' });
  await expect(item).toBeVisible();
  await expect(window.getByRole('menuitem', { name: /Cut|Paste/ })).toBeHidden();
  await window.screenshot({ path: 'test-results/copy.png' });
  await choose(item);
}

const MENU_ITEM = 'Open with Quiet EPUB Reader';

/** The context menu of the Explorer opens the selected books, and offers this only for books. */
export async function openFromMenu(window: Page, books: string[], others: string[]): Promise<void> {
  const entry = (name: string) => window.getByRole('treeitem', { name });
  const item = window.getByRole('menuitem', { name: MENU_ITEM });
  for (const name of others) {
    await entry(name).click({ button: 'right' });
    await expect(window.getByRole('menuitem', { name: /^Copy Path/ })).toBeVisible();
    await expect(item).toBeHidden();
    await window.keyboard.press('Escape');
  }
  // The last of the others stays selected, and must not open.
  for (const name of books) await entry(name).click({ modifiers: ['ControlOrMeta'] });
  await entry(books.at(-1)!).click({ button: 'right' });
  await expect(item).toBeVisible();
  await window.screenshot({ path: 'test-results/menu.png' });
  await choose(item);
  for (const name of books) await expect(window.getByRole('tab', { name })).toBeVisible();
  for (const name of others) await expect(window.getByRole('tab', { name })).toBeHidden();
}

const fontLoaded = (book: Frame) =>
  expect.poll(() => book.evaluate(() => [...document.fonts].some(font => /Reader Serif/.test(font.family) && font.status === 'loaded'))).toBe(true);

/** What phase 0 has to prove in every edition of VS Code. */
export async function checkReader(window: Page): Promise<void> {
  const book = await bookFrame(window);
  await expect(book.locator('h1')).toHaveText('Глава първа');
  await expect(book.locator('h1')).toHaveCSS('letter-spacing', '3px');
  await expect(book.locator('#styled')).toHaveCSS('margin-left', '37px');
  expect(await book.evaluate(() => crypto.subtle !== undefined)).toBe(true);

  // A VS Code shortcut works while the focus is in the book.
  await book.locator('h1').click();
  await window.keyboard.press('F1');
  await expect(window.locator('.quick-input-widget')).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(window.locator('.quick-input-widget')).toBeHidden();

  // The reader's own font arrives from the extension's folder.
  await fontLoaded(book);
  await expect(window.locator('.statusbar')).toContainText('100%');

  await window.getByRole('button', { name: /^Contents/ }).click();
  const page = window.frameLocator('iframe.webview.ready').frameLocator('iframe[title]').first();
  await expect(page.getByRole('treeitem', { name: 'Глава първа' })).toBeFocused();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('tree')).toBeHidden();

  // The keys of the search work from the book, and the focus stays in the field.
  await book.locator('h1').click();
  await window.keyboard.press('ControlOrMeta+f');
  const field = page.getByRole('searchbox', { name: 'Search the whole book' });
  await expect(field).toBeFocused();
  await window.waitForTimeout(500);
  await expect(field).toBeFocused();
  await field.fill('глава');
  await window.keyboard.press('Enter');
  const marked = () => book.evaluate(() => String([...(CSS.highlights.get('reader-current') ?? [])][0] ?? ''));
  await expect.poll(marked).toBe('Глава');
  // In a narrow editor the panel is already closed and Escape goes to the book. Both ways remove the marks.
  await window.keyboard.press('Escape');
  await expect(field).toBeHidden();
  await expect.poll(marked).toBe('');
  await window.keyboard.press('F3');
  await expect.poll(marked).toBe('Глава');
}

const SEPIA = 'rgb(246, 236, 217)';

/** VS Code keeps the position and the appearance after the book is closed. */
export async function checkMemory(window: Page, file: string): Promise<void> {
  const entry = window.getByRole('treeitem', { name: file });
  const tab = window.getByRole('tab', { name: file });
  const progress = window.locator('.statusbar').getByText(/^\d+%$/);
  await entry.dblclick();
  const first = await bookFrame(window, 'Дълга глава');
  await expect(first.locator('h1')).toBeInViewport();
  // The font changes how much fits on a page, and so the percent.
  await fontLoaded(first);
  const start = await progress.textContent();
  // The arrow works at once, without a click in the book.
  await window.keyboard.press('ArrowRight');
  await expect(progress).not.toHaveText(start!);
  await window.keyboard.press('PageDown');
  await window.keyboard.press('PageDown');

  await window.getByRole('button', { name: 'Appearance…' }).click();
  const panel = window.frameLocator('iframe.webview.ready').frameLocator('iframe[title]').first();
  const dialog = panel.getByRole('dialog', { name: 'Appearance' });
  await dialog.getByRole('radio', { name: 'Sepia' }).click();
  await expect(first.locator('html')).toHaveCSS('background-color', SEPIA);
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const place = await progress.textContent();

  await tab.click({ button: 'middle' });
  await expect(tab).toBeHidden();
  await entry.dblclick();
  const book = await bookFrame(window, 'Дълга глава');
  await expect(book.locator('html')).toHaveCSS('background-color', SEPIA);
  await expect(book.locator('h1')).not.toBeInViewport();
  await expect(progress).toHaveText(place!);
}
