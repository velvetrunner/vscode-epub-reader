import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { contentSecurityPolicy } from '../../src/shared/csp';
import { hostileBook, plainBook } from '../fixtures/books';

const ORIGIN = 'https://webview.test';
const strings = { opening: 'opening', unreadable: 'unreadable: {0}', invalid: 'invalid: {0}' };

/** The webview page with its real policy, and a stand-in for the VS Code API that keeps the messages. */
async function openInPage(page: Page, book: Uint8Array): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      requests.push(url.href);
      return route.abort();
    }
    if (url.pathname === '/main.js') return route.fulfill({ contentType: 'text/javascript', body: readFileSync('dist/webview/main.js') });
    if (url.pathname === '/main.css') return route.fulfill({ contentType: 'text/css', body: readFileSync('dist/webview/main.css') });
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy('n', ORIGIN)}"><link rel="stylesheet" href="/main.css"></head>
<body data-strings='${JSON.stringify(strings)}'><script nonce="n">window.sent = []; window.acquireVsCodeApi = () => ({ postMessage: m => sent.push(m) });</script><script nonce="n" src="/main.js"></script></body></html>`,
    });
  });
  await page.goto(ORIGIN);
  await page.evaluate(bytes => window.postMessage({ type: 'open', data: Uint8Array.from(atob(bytes), c => c.charCodeAt(0)) }), Buffer.from(book).toString('base64'));
  return requests;
}

const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: unknown[] }).sent);
const pwned = (page: Page) => page.evaluate(() => (window as unknown as { pwned?: string }).pwned);

test('shows the first chapter with the styles, images and formulas of the book', async ({ page }) => {
  await openInPage(page, plainBook());
  const book = page.frameLocator('iframe.book');
  await expect(book.locator('h1')).toHaveText('Глава първа');
  await expect(page.locator('iframe.book')).toHaveAttribute('title', 'Пробна книга');
  await expect(book.locator('h1')).toHaveCSS('letter-spacing', '3px');
  await expect(book.locator('#styled')).toHaveCSS('margin-left', '37px');
  await expect(book.locator('[lang=sa]')).toHaveCount(1);
  expect(await book.locator('#dot').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(10);
  const fraction = await book.locator('#frac').boundingBox();
  expect(fraction!.height).toBeGreaterThan(fraction!.width);
  await expect(page.locator('.status')).toHaveCount(0);
});

test('never runs a script of the book and never uses the network', async ({ page }) => {
  const requests = await openInPage(page, hostileBook());
  const book = page.frameLocator('iframe.book');
  await book.locator('h1').click();
  await book.locator('#js').click();
  await page.waitForTimeout(300);
  expect(await pwned(page)).toBeUndefined();
  expect(requests).toEqual([]);
  await expect(book.locator('script, iframe, meta[http-equiv]')).toHaveCount(0);
  await expect(book.locator('h1')).toBeVisible();
});

test('the policy and the sandbox hold without the sanitizer', async ({ page }) => {
  await openInPage(page, plainBook());
  await expect(page.frameLocator('iframe.book').locator('h1')).toBeVisible();
  await page.evaluate(async () => {
    for (const sandbox of ['allow-same-origin', 'allow-same-origin allow-scripts']) {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', sandbox);
      frame.src = URL.createObjectURL(new Blob(['<script>parent.pwned = 1</script><img src=x onerror="parent.pwned = 2">'], { type: 'text/html' }));
      await new Promise(resolve => { frame.onload = resolve; document.body.append(frame); });
    }
  });
  await page.waitForTimeout(300);
  expect(await pwned(page)).toBeUndefined();
});

test('forwards keys to the page and external links to the extension', async ({ page }) => {
  await openInPage(page, plainBook());
  const book = page.frameLocator('iframe.book');
  await expect(book.locator('h1')).toBeVisible();
  await page.evaluate(() => {
    const keys: string[] = [];
    Object.assign(window, { keys });
    window.addEventListener('keydown', e => { keys.push(`${e.ctrlKey}+${e.key}+${e.keyCode}`); if (e.key === 'p') e.preventDefault(); });
  });
  await book.locator('h1').click();
  await page.keyboard.press('Control+p');
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => (window as unknown as { keys: string[] }).keys)).toEqual(['true+Control+17', 'true+p+80', 'true+Control+17']);
  await book.locator('#web').click();
  await expect.poll(() => sent(page)).toContainEqual({ type: 'openExternal', url: 'https://example.org/' });
});

test('reports a file that is not a book', async ({ page }) => {
  await openInPage(page, new TextEncoder().encode('not a zip file'));
  await expect(page.locator('.status')).toHaveText(/^invalid: /);
});
