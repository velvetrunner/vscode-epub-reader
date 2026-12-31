import { expect, test, type Page } from '@playwright/test';
import { customBook, xhtml } from '../fixtures/books';
import { chapterShown, openInPage, sent, tell } from './page';

const TEXT = `<h1>Начало</h1><p id="p">Железният път<a id="r" epub:type="noteref" href="#n">1</a></p><aside id="n" epub:type="footnote"><p>Скрита бележка</p></aside>`;

interface Menu { x: number; y: number; context: string }
const menus = (page: Page) => page.evaluate(() => (window as unknown as { menus: Menu[] }).menus);

/** Opens the book and listens for the right click as VS Code does. */
async function open(page: Page): Promise<void> {
  await openInPage(page, customBook({ items: [{ path: 'c1.xhtml', data: xhtml('1', TEXT) }] }));
  await chapterShown(page, 'Начало');
  await page.evaluate(() => {
    const list: Menu[] = ((window as unknown as { menus: Menu[] }).menus = []);
    window.addEventListener('contextmenu', event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const element = (event.target as Element).closest<HTMLElement>('[data-vscode-context]');
      list.push({ x: event.clientX, y: event.clientY, context: element?.dataset['vscodeContext'] ?? '' });
    });
  });
}

test.use({ viewport: { width: 1300, height: 800 } });

test('context menu: opens at the mouse, only when some text is selected', async ({ page }) => {
  await open(page);
  const text = page.frameLocator('iframe.book').locator('#p');
  const { x, y } = (await text.boundingBox())!;
  await page.mouse.click(x + 20, y + 10, { button: 'right' });
  // The empty margin around the book has nothing to copy.
  await page.mouse.click(3, 400, { button: 'right' });
  expect(await menus(page)).toEqual([]);

  await text.click({ clickCount: 3 });
  await page.mouse.click(x + 20, y + 10, { button: 'right' });
  const [menu, ...others] = await menus(page);
  expect(others).toEqual([]);
  expect(menu!.x).toBeCloseTo(x + 20, -0.5);
  expect(menu!.y).toBeCloseTo(y + 10, -0.5);
  expect(JSON.parse(menu!.context)).toEqual({ preventDefaultContextMenuItems: true, epubReaderSelection: true });
});

test('context menu: copies from a note', async ({ page }) => {
  await open(page);
  await page.frameLocator('iframe.book').locator('#r').click();
  await expect(page.locator('.note button').first()).toBeVisible();
  const text = page.frameLocator('.note iframe').locator('#n p');
  await text.click({ clickCount: 3 });
  await text.click({ button: 'right' });
  expect(await menus(page)).toHaveLength(1);
  // A function made inside the frame would not run, because scripts are off there.
  await page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>('.note iframe')!.contentDocument!;
    doc.addEventListener('copy', () => (document.body.dataset['copied'] = doc.getSelection()!.toString().trim()));
  });
  await tell(page, { type: 'copy' });
  await expect(page.locator('body')).toHaveAttribute('data-copied', 'Скрита бележка');
  await expect(page.locator('.note')).toBeVisible();
});

test('context menu: the extension copies the text when the browser does not allow it', async ({ page }) => {
  await open(page);
  const text = page.frameLocator('iframe.book').locator('#p');
  await text.evaluate(element => (element.ownerDocument.execCommand = () => false));
  await text.click({ clickCount: 3 });
  await text.click({ button: 'right' });
  await tell(page, { type: 'copy' });
  await expect.poll(async () => (await sent(page)).filter(message => (message as { type: string }).type === 'copyText')).toEqual([{ type: 'copyText', text: expect.stringContaining('Железният път') }]);
});
