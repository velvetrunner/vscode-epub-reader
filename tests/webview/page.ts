import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { contentSecurityPolicy } from '../../src/shared/csp';
import type { Strings } from '../../src/shared/protocol';

const ORIGIN = 'https://webview.test';
const strings: Strings = {
  opening: 'opening',
  unreadable: 'unreadable: {0}',
  invalid: 'invalid: {0}',
  notEpub: 'not an epub',
  protected: 'protected',
  protectedBy: 'protected by {0}',
};

/** The webview page with its real policy, and a stand-in for the VS Code API that keeps the messages. */
export async function openInPage(page: Page, book: Uint8Array): Promise<string[]> {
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

export const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: unknown[] }).sent);
export const pwned = (page: Page) => page.evaluate(() => (window as unknown as { pwned?: string }).pwned);

