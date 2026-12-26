import type { Strings, ToExtension, ToWebview } from '../shared/protocol';
import { openBook } from './book';
import { BookFrame } from './frame';

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };

const vscode = acquireVsCodeApi();
const strings = JSON.parse(document.body.dataset['strings'] ?? '{}') as Strings;

const status = document.createElement('p');
status.className = 'status';
status.setAttribute('role', 'status');
document.body.append(status);
status.textContent = strings.opening;

window.addEventListener('message', (event: MessageEvent<ToWebview>) => {
  const message = event.data;
  if (message.type === 'open') void show(message.data);
  else if (message.type === 'unreadable') status.textContent = strings.unreadable.replace('{0}', message.reason);
});

async function show(data: Uint8Array): Promise<void> {
  try {
    const book = await openBook(data);
    const frame = new BookFrame(book, url => vscode.postMessage({ type: 'openExternal', url }));
    document.body.append(frame.element);
    await frame.showSection(book.firstSection());
    status.remove();
    frame.element.focus();
  } catch (error) {
    document.querySelector('.book')?.remove();
    status.textContent = strings.invalid.replace('{0}', error instanceof Error ? error.message : String(error));
    document.body.append(status);
  }
}

vscode.postMessage({ type: 'ready' });
