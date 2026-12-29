import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { contentSecurityPolicy } from '../../src/shared/csp';
import { DEFAULT_APPEARANCE, type Appearance } from '../../src/shared/appearance';
import type { Position, Progress, Strings, ToWebview } from '../../src/shared/protocol';

const ORIGIN = 'https://webview.test';
const strings: Strings = {
  opening: 'opening',
  unreadable: 'unreadable: {0}',
  invalid: 'invalid: {0}',
  notEpub: 'not an epub',
  protected: 'protected',
  protectedBy: 'protected by {0}',
  appearance: 'Appearance',
  close: 'Close',
  layout: 'Layout',
  pages: 'Pages',
  scroll: 'Scrolling',
  columns: 'Columns',
  oneColumn: 'One',
  twoColumns: 'Two',
  width: 'Column width',
  palette: 'Colors',
  auto: 'Automatic',
  light: 'Light',
  sepia: 'Sepia',
  dark: 'Dark',
  size: 'Text size',
  lineHeight: 'Line height',
  font: 'Font',
  devanagari: 'Devanagari font',
  system: 'System',
  override: 'Replace the typography of the book',
  overrideHint: 'Also where the book sets its own.',
  contents: 'Contents',
  noContents: 'No contents',
  note: 'Note {0}',
  showInBook: 'Show in the book',
  page: 'Page {0}',
  sizeChanged: 'Text size {0}%',
  em: '{0} em',
  percent: '{0}%',
  search: 'Search',
  searchBook: 'Search the whole book',
  searching: 'Searching…',
  results: 'Results',
  found: 'Results: {0}',
  foundMost: 'The first {0} results',
  nothingFound: 'Nothing found',
  resultOf: 'Result {0} of {1}',
  recording: 'Recording',
  play: 'Play',
  pause: 'Pause',
  place: 'Position in the recording',
  placeOf: '{0} of {1}',
  speed: 'Speed {0}',
  playFrom: 'Play from {0}',
  unplayable: 'This recording cannot be played.',
  openInBrowser: 'Open in the browser',
};

/** The webview page with its real policy, and a stand-in for the VS Code API that keeps the messages. */
export async function openInPage(page: Page, book: Uint8Array, options: { appearance?: Partial<Appearance>; position?: Position; body?: string; fontDelay?: number; state?: string } = {}): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      requests.push(url.href);
      return route.abort();
    }
    if (url.pathname === '/main.js') return route.fulfill({ contentType: 'text/javascript', body: readFileSync('dist/webview/main.js') });
    if (url.pathname === '/decoder.js') return route.fulfill({ contentType: 'text/javascript', body: readFileSync('dist/webview/decoder.js') });
    if (url.pathname === '/main.css') return route.fulfill({ contentType: 'text/css', body: readFileSync('dist/webview/main.css') });
    if (url.pathname.startsWith('/fonts/')) {
      if (options.fontDelay) await new Promise(resolve => setTimeout(resolve, options.fontDelay));
      return route.fulfill({ contentType: 'font/woff2', body: readFileSync(`assets${url.pathname}`) });
    }
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy('n', ORIGIN)}"><link rel="stylesheet" href="/main.css"></head>
<body ${options.body ?? ''} data-fonts="${ORIGIN}/fonts" data-decoder="${ORIGIN}/decoder.js" data-strings='${JSON.stringify(strings)}'><script nonce="n">window.sent = []; window.acquireVsCodeApi = () => ({ getState: () => (${options.state || 'undefined'}), setState: () => undefined, postMessage: m => { sent.push(m); if (m.type === 'opened') window.postMessage({ type: 'position', position: ${JSON.stringify(options.position ?? null)} }); } });</script><script nonce="n" src="/main.js"></script></body></html>`,
    });
  });
  await page.goto(ORIGIN);
  await page.evaluate(
    ([bytes, appearance]) => window.postMessage({ type: 'open', data: Uint8Array.from(atob(bytes), c => c.charCodeAt(0)), appearance }),
    [Buffer.from(book).toString('base64'), { ...DEFAULT_APPEARANCE, ...options.appearance }] as const,
  );
  return requests;
}

export const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: unknown[] }).sent);
/** Whether a font of the reader has arrived. On a busy computer it can be late, and then the chapter is laid out again. */
export const fontLoaded = (page: Page) =>
  page.frameLocator('iframe.book').locator('html').evaluate(root => [...root.ownerDocument.fonts].some(font => font.status === 'loaded'));
/** Waits until the chapter with this heading is laid out. Its text is there earlier, but until then the reader ignores the keys. */
export async function chapterShown(page: Page, heading: string): Promise<void> {
  await expect(page.frameLocator('iframe.book').locator('h1')).toHaveText(heading);
  await expect(page.locator('iframe.book')).not.toHaveClass(/loading/);
}
export const pwned = (page: Page) => page.evaluate(() => (window as unknown as { pwned?: string }).pwned);


/** A message from the extension. */
export const tell = (page: Page, message: ToWebview) => page.evaluate(m => window.postMessage(m), message);

export async function progress(page: Page): Promise<Progress> {
  const messages = (await sent(page)) as { type: string; progress: Progress }[];
  return messages.filter(message => message.type === 'progress').at(-1)!.progress;
}
