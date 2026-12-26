import { expect, type Frame, type Page } from '@playwright/test';

/** Finds the book's frame: VS Code nests the webview page two frames deep, and the book is one deeper. */
export async function bookFrame(window: Page): Promise<Frame> {
  let found: Frame | undefined;
  await expect
    .poll(
      async () => {
        for (const frame of window.frames()) {
          if (!frame.url().startsWith('blob:')) continue;
          if (await frame.locator('h1').count().catch(() => 0)) found = frame;
        }
        return !!found;
      },
      { timeout: 20_000, message: 'the book frame appears' },
    )
    .toBe(true);
  return found!;
}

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
}
