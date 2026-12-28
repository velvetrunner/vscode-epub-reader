import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { open } from '@vscode/test-web';
import { longBook, plainBook } from '../fixtures/books';
import { checkMemory, checkReader, extensionReady, openFromMenu } from './reader';

test('web: opens a book from a virtual workspace', async ({ page }) => {
  const root = mkdtempSync(path.join(tmpdir(), 'epub-'));
  writeFileSync(path.join(root, 'book.epub'), plainBook());
  writeFileSync(path.join(root, 'long.epub'), longBook());
  writeFileSync(path.join(root, 'notes.txt'), '');
  const server = await open({
    browserType: 'none',
    quality: 'stable',
    port: 3100,
    extensionDevelopmentPath: path.resolve('.'),
    folderPath: root,
  });
  const messages: string[] = [];
  page.on('console', message => messages.push(message.text().slice(0, 500)));
  try {
    // The server says that it is open before it listens.
    await expect(() => page.goto('http://localhost:3100')).toPass({ timeout: 30_000 });
    const book = page.getByRole('treeitem', { name: 'book.epub' });
    await book.waitFor({ timeout: 60_000 });
    await extensionReady(page);
    await openFromMenu(page, ['book.epub'], ['notes.txt']);
    await checkReader(page);
    await expect(page.locator('.statusbar')).toBeVisible();
    await checkMemory(page, 'long.epub');
    await page.screenshot({ path: 'test-results/web.png' });
  } catch (error) {
    // The log of the job is easier to reach than its files.
    console.log(messages.slice(-40).join('\n'));
    console.log(await page.locator('body').ariaSnapshot());
    throw error;
  } finally {
    server.dispose();
  }
});
