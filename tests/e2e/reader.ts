import { expect, type Frame, type Page } from '@playwright/test';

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
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const place = await progress.textContent();

  await tab.click({ button: 'middle' });
  await expect(tab).toBeHidden();
  await entry.dblclick();
  const book = await bookFrame(window, 'Дълга глава');
  await expect(book.locator('html')).toHaveCSS('background-color', 'rgb(246, 236, 217)');
  await expect(book.locator('h1')).not.toBeInViewport();
  await expect(progress).toHaveText(place!);
}
