import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';
import { customBook, longBook, plainBook, xhtml } from '../fixtures/books';
import { bookFrame, checkMemory, checkReader, copyFromMenu, extensionReady, openFromMenu } from './reader';

test('desktop: opens a book in a restricted workspace', async () => {
  const executablePath = process.env['VSCODE_EXECUTABLE'] ?? (await downloadAndUnzipVSCode(process.env['VSCODE_VERSION'] ?? 'stable'));
  const root = mkdtempSync(path.join(tmpdir(), 'epub-'));
  const file = path.join(root, 'книга.epub');
  writeFileSync(file, plainBook());
  writeFileSync(path.join(root, 'дълга.epub'), longBook());
  writeFileSync(path.join(root, 'ГЛАВНИ.EPUB'), plainBook());
  const recording = readFileSync('tests/fixtures/media/tone.m4a');
  const server = createServer((request, response) => {
    const found = request.url === '/tone.m4a';
    response.writeHead(found ? 200 : 404).end(found ? recording : '');
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const recorded = customBook({
    items: [
      { path: 'c1.xhtml', data: xhtml('1', `<h1>Запис</h1><audio controls="controls" src="tone.m4a"></audio><audio controls="controls" src="http://127.0.0.1:${port}/tone.m4a"></audio>`) },
      { path: 'tone.m4a', type: 'audio/mp4', data: new Uint8Array(recording), resource: true },
    ],
  });
  writeFileSync(path.join(root, 'запис.epub'), recorded);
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
    await app.evaluate(({ clipboard }) => clipboard.clear());
    await copyFromMenu(window);
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Железният път');
    expect(await app.evaluate(({ clipboard }) => clipboard.readHTML())).toContain('<p');
    await checkMemory(window, 'дълга.epub');
    await window.screenshot({ path: 'test-results/desktop.png' });

    // VS Code has no decoder for AAC, so this is the reader's own.
    await window.getByRole('treeitem', { name: 'запис.epub' }).dblclick();
    const player = (await bookFrame(window, 'Запис')).locator('reader-player').first();
    await expect(player.locator('.time')).toHaveText('0:00 / 1:00');
    await player.getByRole('button', { name: 'Play' }).click();
    await expect(player.locator('.time')).toHaveText('0:02 / 1:00');
    // Here the extension also has to read the file, because the page may not.
    const remote = (await bookFrame(window, 'Запис')).locator('reader-player').last();
    await expect(remote.locator('.time')).toHaveText('127.0.0.1');
    await remote.getByRole('button', { name: 'Play' }).click();
    await expect(remote.locator('.time')).toHaveText('0:02 / 1:00');
    await expect(player.getByRole('button', { name: 'Play' })).toBeVisible();
  } finally {
    await app.close();
    server.close();
  }
});
