import type { Appearance } from '../shared/appearance';
import type { Position, Strings, ToExtension, ToWebview } from '../shared/protocol';
import { Announcer } from './announcer';
import { Book, BookError } from './book';
import { BookFrame, type Location, type Reason } from './frame';
import { AppearancePanel } from './panel';
import { ContentsPanel } from './toc';

/** What the page remembers while its tab is hidden. */
interface State {
  contents?: boolean;
}

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void; getState(): State | undefined; setState(state: State): void };

const vscode = acquireVsCodeApi();
const strings = JSON.parse(document.body.dataset['strings'] ?? '{}') as Strings;
const fonts = document.body.dataset['fonts'] ?? '';

const status = document.createElement('p');
status.className = 'status';
status.setAttribute('role', 'status');
document.body.append(status);
status.textContent = strings.opening;

const announcer = new Announcer();
let contents: ContentsPanel | undefined;
let chapter: string | null = null;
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
      if (message.announce) announcer.say(strings.sizeChanged.replace('{0}', String(message.appearance.size)));
      return void frame?.setAppearance(message.appearance);
    case 'showAppearance':
      return panel?.toggle();
    case 'toggleContents':
      return contents?.toggle();
  }
});

// VS Code focuses the page; the reader wants the book, or what the person has just opened. After a click on its own
// buttons VS Code does it a little later, and takes the focus back from the contents or the options.
let lastFocus: { element: HTMLElement; at: number } | undefined;
document.addEventListener('focusin', event => {
  const element = event.target as HTMLElement;
  if (element.closest('.contents, dialog')) lastFocus = { element, at: performance.now() };
});
window.addEventListener('focus', () => {
  // While the focus is still moving, the browser ignores a request to move it again.
  setTimeout(() => {
    const active = document.activeElement;
    if (active?.closest('.contents, dialog') || !document.hasFocus()) return;
    const recent = lastFocus && performance.now() - lastFocus.at < 1000 && lastFocus.element.checkVisibility();
    if (lastFocus && (recent || lastFocus.element.closest('dialog[open]'))) lastFocus.element.focus();
    else if (!panel?.element.open) frame?.focus();
  });
});

async function show(data: Uint8Array, appearance: Appearance): Promise<void> {
  try {
    const book = await Book.open(data);
    const position = new Promise<Position | null>(resolve => (receivePosition = resolve));
    vscode.postMessage({ type: 'opened', key: book.key, fixedLayout: book.fixedLayout });
    const stage = document.createElement('main');
    stage.className = 'stage';
    const tree = new ContentsPanel(book.epub.toc ?? [], book.language, strings, {
      go: item => item.href && opened.open(item.href),
      leave: () => opened.focus(),
      toggled: open => vscode.setState({ contents: open }),
    });
    const opened = new BookFrame(book, appearance, fonts, stage, strings, {
      openExternal: url => vscode.postMessage({ type: 'openExternal', url }),
      moved: (location, reason) => {
        const { entry, ...progress } = location;
        vscode.postMessage({ type: 'progress', key: book.key, progress });
        tree.follow(entry);
        announce(location, reason);
      },
      noteOpened: (text, language) => announcer.say(text, language),
    });
    stage.append(opened.element);
    document.body.append(tree.element, stage, announcer.element);
    if (vscode.getState()?.contents) tree.toggle(true, false);
    await opened.restore(await position);
    frame = opened;
    contents = tree;
    panel = new AppearancePanel(
      appearance,
      strings,
      (changed, final) => {
        void opened.setAppearance(changed);
        if (final) vscode.postMessage({ type: 'appearance', appearance: changed });
      },
      () => opened.focus(),
    );
    document.body.append(panel.element);
    status.remove();
    opened.focus();
  } catch (error) {
    document.querySelectorAll('.stage, .contents').forEach(element => element.remove());
    status.textContent = describe(error);
    document.body.append(status);
  }
}

/** Every page turn says the new place. Scrolling says only a new chapter. */
function announce(location: Location, reason: Reason): void {
  const newChapter = location.chapter !== chapter;
  chapter = location.chapter;
  if (reason === 'silent') return;
  if (reason === 'scroll') {
    if (newChapter && chapter) announcer.say(chapter);
    return;
  }
  const page = location.page && strings.page.replace('{0}', location.page);
  const percent = strings.percent.replace('{0}', String(Math.floor(location.fraction * 100 + 1e-6)));
  announcer.say([page, chapter, percent].filter(Boolean).join(', '));
}

function describe(error: unknown): string {
  if (!(error instanceof BookError)) return strings.invalid.replace('{0}', error instanceof Error ? error.message : String(error));
  if (error.code === 'protected') return error.detail ? strings.protectedBy.replace('{0}', error.detail) : strings.protected;
  return strings[error.code].replace('{0}', error.detail);
}

vscode.postMessage({ type: 'ready' });
