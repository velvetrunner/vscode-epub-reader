import type { Appearance } from '../shared/appearance';
import type { Position, Strings, ToExtension, ToWebview } from '../shared/protocol';
import { Book, BookError } from './book';
import { BookFrame } from './frame';
import { AppearancePanel } from './panel';

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };

const vscode = acquireVsCodeApi();
const strings = JSON.parse(document.body.dataset['strings'] ?? '{}') as Strings;
const fonts = document.body.dataset['fonts'] ?? '';

const status = document.createElement('p');
status.className = 'status';
status.setAttribute('role', 'status');
document.body.append(status);
status.textContent = strings.opening;

let frame: BookFrame | undefined;
let panel: AppearancePanel | undefined;
let receivePosition: (position: Position | null) => void = () => undefined;

window.addEventListener('message', (event: MessageEvent<ToWebview>) => {
  const message = event.data;
  switch (message.type) {
    case 'open':
      return void show(message.data, message.appearance);
    case 'unreadable':
      status.textContent = strings.unreadable.replace('{0}', message.reason);
      return;
    case 'position':
      return receivePosition(message.position);
    case 'appearance':
      panel?.update(message.appearance);
      return void frame?.setAppearance(message.appearance);
    case 'showAppearance':
      return panel?.toggle();
  }
});

// VS Code focuses the page; the reader wants the book, or the open dialog.
window.addEventListener('focus', () => {
  if (!panel?.element.open) frame?.element.focus();
});

async function show(data: Uint8Array, appearance: Appearance): Promise<void> {
  try {
    const book = await Book.open(data);
    const position = new Promise<Position | null>(resolve => (receivePosition = resolve));
    vscode.postMessage({ type: 'opened', key: book.key, fixedLayout: book.fixedLayout });
    const opened = new BookFrame(book, appearance, fonts, {
      openExternal: url => vscode.postMessage({ type: 'openExternal', url }),
      moved: progress => vscode.postMessage({ type: 'progress', key: book.key, progress }),
    });
    document.body.append(opened.element);
    await opened.restore(await position);
    frame = opened;
    panel = new AppearancePanel(
      appearance,
      strings,
      (changed, final) => {
        void opened.setAppearance(changed);
        if (final) vscode.postMessage({ type: 'appearance', appearance: changed });
      },
      () => opened.element.focus(),
    );
    document.body.append(panel.element);
    status.remove();
    opened.element.focus();
  } catch (error) {
    document.querySelector('.book')?.remove();
    status.textContent = describe(error);
    document.body.append(status);
  }
}

function describe(error: unknown): string {
  if (!(error instanceof BookError)) return strings.invalid.replace('{0}', error instanceof Error ? error.message : String(error));
  if (error.code === 'protected') return error.detail ? strings.protectedBy.replace('{0}', error.detail) : strings.protected;
  return strings[error.code].replace('{0}', error.detail);
}

vscode.postMessage({ type: 'ready' });
