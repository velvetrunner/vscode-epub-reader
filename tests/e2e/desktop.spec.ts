import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';
import { longBook, plainBook } from '../fixtures/books';
import { bookFrame, checkMemory, checkReader, extensionReady, openFromMenu } from './reader';

test('desktop: opens a book in a restricted workspace', async () => {
  const executablePath = process.env['VSCODE_EXECUTABLE'] ?? (await downloadAndUnzipVSCode(process.env['VSCODE_VERSION'] ?? 'stable'));
  const root = mkdtempSync(path.join(tmpdir(), 'epub-'));
  const file = path.join(root, 'книга.epub');
  writeFileSync(file, plainBook());
  writeFileSync(path.join(root, 'дълга.epub'), longBook());
  writeFileSync(path.join(root, 'ГЛАВНИ.EPUB'), plainBook());
  writeFileSync(path.join(root, 'notes.txt'), '');
  mkdirSync(path.join(root, 'unpacked.epub'));
  // Playwright cannot see the menus of the operating system.
  mkdirSync(path.join(root, 'user/User'), { recursive: true });
  writeFileSync(path.join(root, 'user/User/settings.json'), JSON.stringify({ 'window.menuStyle': 'custom' }));

  // No --disable-workspace-trust: the folder is unknown, so VS Code opens it in Restricted Mode.
  const app = await _electron.launch({
    executablePath,
    args: [
      '--no-sandbox', '--disable-gpu', '--skip-welcome', '--skip-release-notes', '--disable-updates', 
      `--user-data-dir=${path.join(root, 'user')}`, `--extensions-dir=${path.join(root, 'extensions')}`,
      `--extensionDevelopmentPath=${path.resolve('.')}`, root,
    ],
    env: { ...process.env, DONT_PROMPT_WSL_INSTALL: '1' } as Record<string, string>,
  });
  try {
    const window = await app.firstWindow();
    const trust = window.getByRole('button', { name: /No, I don.t trust/ });
    await trust.click({ timeout: 15_000 }).catch(() => undefined);
    await extensionReady(window);
    await openFromMenu(window, ['ГЛАВНИ.EPUB', 'книга.epub'], ['notes.txt', 'unpacked.epub']);
    await checkReader(window);
    await expect(window.locator('.statusbar')).toContainText('Restricted Mode');

    // Ctrl+C copies the book's selection.
    const book = await bookFrame(window);
    await book.locator('#styled').click({ clickCount: 3 });
    await window.keyboard.press('Control+c');
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Железният път');
    await checkMemory(window, 'дълга.epub');
    await window.screenshot({ path: 'test-results/desktop.png' });
  } finally {
    await app.close();
  }
});
