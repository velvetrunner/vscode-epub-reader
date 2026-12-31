import type { Appearance } from '../shared/appearance';
import type { Position, Strings, ToExtension, ToWebview } from '../shared/protocol';
import { Announcer } from './announcer';
import { Book, BookError } from './book';
import { copySelection } from './contextMenu';
import { BookFrame, type Location, type Reason } from './frame';
import { Players, type OpenRecording } from './media/players';
import { AppearancePanel } from './panel';
import { BookSearch } from './search';
import { SearchPanel } from './searchPanel';
import { ContentsPanel } from './toc';

/** What the page remembers while its tab is hidden. */
interface State {
  contents?: boolean;
  search?: string;
  recording?: OpenRecording | undefined;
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
let search: SearchPanel | undefined;
/** Which result a move leads to, to say it together with the place. */
let result = '';
let chapter: string | null = null;
let frame: BookFrame | undefined;
let panel: AppearancePanel | undefined;
let players: Players | undefined;
let recording: OpenRecording | undefined;
/** Files from the web that the extension still reads. */
const awaited = new Map<string, ((data: Uint8Array<ArrayBuffer> | null) => void)[]>();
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
    case 'media':
      awaited.get(message.url)?.forEach(resolve => resolve(message.data && new Uint8Array(message.data)));
      return void awaited.delete(message.url);
    case 'copy': {
      const text = copySelection();
      if (text) vscode.postMessage({ type: 'copyText', text });
      return;
    }
    case 'playPause':
      return players?.toggle();
    case 'showAppearance':
      return panel?.toggle();
    case 'toggleContents':
      if (!contents?.open) search?.close(false);
      return contents?.toggle();
    case 'showSearch':
      contents?.toggle(false, false);
      return search?.show(frame?.selectedText);
    case 'nextResult':
      return void search?.step(1);
    case 'previousResult':
      return void search?.step(-1);
  }
});

// VS Code focuses the page; the reader wants the book, or what the person has just opened. After a click on its own
// buttons VS Code does it a little later, and takes the focus back from the contents or the options.
let lastFocus: { element: HTMLElement; at: number } | undefined;
document.addEventListener('focusin', event => {
  const element = event.target as HTMLElement;
  if (element.closest('.side, .player, dialog')) lastFocus = { element, at: performance.now() };
});
window.addEventListener('focus', () => {
  // While the focus is still moving, the browser ignores a request to move it again.
  setTimeout(() => {
    const active = document.activeElement;
    if (active?.closest('.side, .player, dialog') || !document.hasFocus()) return;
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
      toggled: remember,
    });
    const openExternal = (url: string) => vscode.postMessage({ type: 'openExternal', url });
    const media = new Players(book, strings, {
      fetch: url =>
        new Promise(resolve => {
          awaited.set(url, [...(awaited.get(url) ?? []), resolve]);
          vscode.postMessage({ type: 'fetchMedia', url });
        }),
      openExternal,
      show: (section, find) => void opened.showElement(section, find),
      closed: () => opened.focus(),
      save: latest => {
        recording = latest;
        remember();
      },
    });
    const opened: BookFrame = new BookFrame(book, appearance, fonts, stage, strings, media, {
      openExternal,
      moved: (location, reason) => {
        const { entry, ...progress } = location;
        vscode.postMessage({ type: 'progress', key: book.key, progress });
        tree.follow(entry);
        announce(location, reason);
      },
      noteOpened: (text, language) => announcer.say(text, language),
    });
    const finder = new SearchPanel(new BookSearch(book, opened.contents), book.language, strings, {
      query: query => opened.mark(query),
      show: (found, query, position, leave) => {
        result = position;
        if (leave) {
          lastFocus = undefined;
          opened.focus();
        }
        void opened.showResult(found, query).finally(() => (result = ''));
      },
      leave: () => opened.focus(),
      toggled: remember,
      say: text => announcer.say(text),
    });
    contents = tree;
    search = finder;
    stage.append(opened.element, media.element);
    document.body.append(tree.element, finder.element, stage, announcer.element);
    const state = vscode.getState();
    recording = state?.recording;
    if (state?.contents) tree.toggle(true, false);
    if (state?.search !== undefined) finder.restore(state.search);
    await opened.restore(await position);
    frame = opened;
    players = media;
    if (state?.recording) void media.restore(state.recording);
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
    contents = search = players = undefined;
    document.querySelectorAll('.stage, .side').forEach(element => element.remove());
    status.textContent = describe(error);
    document.body.append(status);
  }
}

function remember(): void {
  vscode.setState({ contents: contents?.open, search: search?.query, recording });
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
  announcer.say([result, page, chapter, percent].filter(Boolean).join(', '));
}

function describe(error: unknown): string {
  if (!(error instanceof BookError)) return strings.invalid.replace('{0}', error instanceof Error ? error.message : String(error));
  if (error.code === 'protected') return error.detail ? strings.protectedBy.replace('{0}', error.detail) : strings.protected;
  return strings[error.code].replace('{0}', error.detail);
}

vscode.postMessage({ type: 'ready' });
