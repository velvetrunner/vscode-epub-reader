import * as vscode from 'vscode';
import { contentSecurityPolicy } from '../shared/csp';
import { RANGES, readAppearance, type Appearance } from '../shared/appearance';
import type { Progress, Strings, ToExtension, ToWebview } from '../shared/protocol';
import { Positions } from './positions';

const APPEARANCE = 'appearance';
/** How long VS Code may still give an older value after a write. Measured: about 200 ms. */
const ECHO = 2000;

export class EpubEditorProvider implements vscode.CustomReadonlyEditorProvider {
  static readonly viewType = 'epubReader.book';

  readonly #panels = new Map<vscode.WebviewPanel, Progress | null>();
  readonly #positions: Positions;
  /** What was chosen here last, until VS Code surely gives it. After that, a choice from another window counts. */
  #chosen: { appearance: Appearance; until: number } | undefined;
  readonly #status = vscode.window.createStatusBarItem('epubReader.progress', vscode.StatusBarAlignment.Right, 100);

  constructor(private readonly context: vscode.ExtensionContext) {
    const { fs } = vscode.workspace;
    const file = (name: string) => vscode.Uri.joinPath(context.globalStorageUri, 'positions', name);
    this.#positions = new Positions({
      read: async name => new TextDecoder().decode(await fs.readFile(file(name))),
      write: (name, text) => Promise.resolve(fs.writeFile(file(name), new TextEncoder().encode(text))),
    });
    this.#status.name = vscode.l10n.t('EPUB reading progress');
    context.subscriptions.push(this.#status);
    // The appearance follows the person to their other computers. Positions stay on this one.
    context.globalState.setKeysForSync([APPEARANCE]);
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => undefined };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
    const { webview } = panel;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    webview.options = { enableScripts: true, enableForms: false, localResourceRoots: [dist] };
    this.#panels.set(panel, null);

    // The page asks for the book each time it loads, also when a hidden tab is shown again.
    webview.onDidReceiveMessage((message: ToExtension) => this.#receive(document, panel, message));
    panel.onDidChangeViewState(() => this.#showProgress());
    panel.onDidDispose(() => {
      this.#panels.delete(panel);
      this.#showProgress();
    });
    webview.html = pageHtml(webview, dist);
  }

  /** Opens a panel in the book that the person is reading. */
  async show(what: 'showAppearance' | 'toggleContents' | 'showSearch'): Promise<void> {
    const panel = this.#active();
    if (!panel) return;
    panel.reveal();
    await send(panel, { type: what });
  }

  /** Goes through the results of the search, plays the recording, or copies the selected text. The focus stays where it is. */
  async step(which: 'nextResult' | 'previousResult' | 'playPause' | 'copy'): Promise<void> {
    const panel = this.#active();
    if (panel) await send(panel, { type: which });
  }

  async changeSize(steps: 1 | -1): Promise<void> {
    const appearance = this.#appearance;
    const changed = readAppearance({ ...appearance, size: appearance.size + steps * RANGES.size.step });
    await this.#choose(changed);
    for (const panel of this.#panels.keys()) await send(panel, { type: 'appearance', appearance: changed, announce: panel.active });
  }

  async #receive(document: vscode.CustomDocument, panel: vscode.WebviewPanel, message: ToExtension): Promise<void> {
    switch (message.type) {
      case 'ready':
        await send(panel, await readBook(document.uri, this.#appearance));
        break;
      case 'opened':
        await send(panel, { type: 'position', position: await this.#positions.get(message.key) });
        if (message.fixedLayout) {
          void vscode.window.showInformationMessage(
            vscode.l10n.t('This book has a fixed layout. Support for such books is limited: each page is shown as the publisher made it, without the reading options.'),
          );
        }
        break;
      case 'progress': {
        const { cfi, fraction } = message.progress;
        this.#panels.set(panel, message.progress);
        this.#showProgress();
        await this.#positions.set(message.key, { cfi, fraction });
        break;
      }
      case 'appearance': {
        const appearance = readAppearance(message.appearance);
        await this.#choose(appearance);
        for (const other of this.#panels.keys()) if (other !== panel) await send(other, { type: 'appearance', appearance });
        break;
      }
      case 'fetchMedia':
        await send(panel, { type: 'media', url: message.url, data: await fetchMedia(message.url) });
        break;
      case 'copyText':
        await vscode.env.clipboard.writeText(message.text);
        break;
      case 'openExternal':
        await openExternal(message.url);
        break;
    }
  }

  get #appearance(): Appearance {
    if (this.#chosen && Date.now() < this.#chosen.until) return this.#chosen.appearance;
    return readAppearance(this.context.globalState.get(APPEARANCE));
  }

  async #choose(appearance: Appearance): Promise<void> {
    this.#chosen = { appearance, until: Date.now() + ECHO };
    await this.context.globalState.update(APPEARANCE, appearance);
  }

  #active(): vscode.WebviewPanel | undefined {
    return [...this.#panels.keys()].find(panel => panel.active);
  }

  #showProgress(): void {
    const panel = this.#active();
    const progress = panel && this.#panels.get(panel);
    if (!progress) return this.#status.hide();
    // 100 % only at the very end.
    const percent = Math.floor(progress.fraction * 100 + 1e-6);
    this.#status.text = progress.page
      ? vscode.l10n.t('p. {0} · {1}%', progress.page, percent)
      : vscode.l10n.t('{0}%', percent);
    const place = progress.page
      ? vscode.l10n.t('Page {0} of the printed edition, {1}% of the book read', progress.page, percent)
      : vscode.l10n.t('{0}% of the book read', percent);
    this.#status.tooltip = [progress.chapter, place].filter(Boolean).join('\n');
    this.#status.accessibilityInformation = { label: [progress.chapter, place].filter(Boolean).join(', ') };
    this.#status.show();
  }
}

const send = (panel: vscode.WebviewPanel, message: ToWebview) => panel.webview.postMessage(message);

async function readBook(uri: vscode.Uri, appearance: Appearance): Promise<ToWebview> {
  try {
    // The desktop gives a Node.js Buffer, which VS Code would send to the webview as JSON. Copy it to a plain Uint8Array.
    return { type: 'open', data: new Uint8Array(await vscode.workspace.fs.readFile(uri)), appearance };
  } catch (error) {
    return { type: 'unreadable', reason: error instanceof Error ? error.message : String(error) };
  }
}

/** The largest recording that the reader takes from the web, in bytes. */
const LARGEST = 300 * 2 ** 20;

/** Reads a recording that the person wants to hear. Many servers do not allow a page to read their files. */
async function fetchMedia(url: string): Promise<Uint8Array | null> {
  if (!URL.canParse(url) || !['http:', 'https:'].includes(new URL(url).protocol)) return null;
  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > LARGEST) return null;
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.length;
      if (size > LARGEST) {
        await reader.cancel();
        return null;
      }
      parts.push(part.value);
    }
    const data = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      data.set(part, at);
      at += part.length;
    }
    return data;
  } catch {
    return null;
  }
}

/** The URL comes from the book, so only ordinary web and mail links leave the reader. */
async function openExternal(url: string): Promise<void> {
  if (!URL.canParse(url) || !['http:', 'https:', 'mailto:'].includes(new URL(url).protocol)) return;
  await vscode.env.openExternal(vscode.Uri.parse(url, true));
}

function pageHtml(webview: vscode.Webview, dist: vscode.Uri): string {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, name)).toString();
  const strings: Strings = {
    opening: vscode.l10n.t('Opening the book…'),
    unreadable: vscode.l10n.t('This file could not be read: {0}'),
    invalid: vscode.l10n.t('This book could not be opened: {0}'),
    notEpub: vscode.l10n.t('This file is not an EPUB book.'),
    protected: vscode.l10n.t('This book is protected with DRM, so it cannot be shown here. Read it in the app of the store it comes from.'),
    protectedBy: vscode.l10n.t('This book is protected with DRM ({0}), so it cannot be shown here. Read it in the app of the store it comes from.'),
    appearance: vscode.l10n.t('Appearance'),
    close: vscode.l10n.t('Close'),
    layout: vscode.l10n.t('Layout'),
    pages: vscode.l10n.t('Pages'),
    scroll: vscode.l10n.t('Scrolling'),
    columns: vscode.l10n.t('Columns'),
    oneColumn: vscode.l10n.t('One'),
    twoColumns: vscode.l10n.t('Two, when there is room'),
    width: vscode.l10n.t('Column width'),
    palette: vscode.l10n.t('Colors'),
    auto: vscode.l10n.t('Automatic'),
    light: vscode.l10n.t('Light'),
    sepia: vscode.l10n.t('Sepia'),
    dark: vscode.l10n.t('Dark'),
    size: vscode.l10n.t('Text size'),
    lineHeight: vscode.l10n.t('Line height'),
    font: vscode.l10n.t('Font'),
    devanagari: vscode.l10n.t('Devanagari font'),
    system: vscode.l10n.t('From the system'),
    override: vscode.l10n.t('Replace the typography of the book'),
    overrideHint: vscode.l10n.t('Use this font and line height also where the book sets its own.'),
    contents: vscode.l10n.t('Contents'),
    noContents: vscode.l10n.t('This book has no table of contents.'),
    note: vscode.l10n.t('Note {0}'),
    showInBook: vscode.l10n.t('Show in the book'),
    page: vscode.l10n.t('Page {0}'),
    sizeChanged: vscode.l10n.t('Text size {0}%'),
    em: vscode.l10n.t('{0} em'),
    percent: vscode.l10n.t('{0}%'),
    search: vscode.l10n.t('Search'),
    searchBook: vscode.l10n.t('Search the whole book'),
    searching: vscode.l10n.t('Searching…'),
    results: vscode.l10n.t('Results'),
    found: vscode.l10n.t('Results: {0}'),
    foundMost: vscode.l10n.t('The first {0} results'),
    nothingFound: vscode.l10n.t('Nothing found'),
    resultOf: vscode.l10n.t('Result {0} of {1}'),
    recording: vscode.l10n.t('Recording'),
    play: vscode.l10n.t('Play'),
    pause: vscode.l10n.t('Pause'),
    place: vscode.l10n.t('Position in the recording'),
    placeOf: vscode.l10n.t('{0} of {1}'),
    speed: vscode.l10n.t('Speed {0}'),
    playFrom: vscode.l10n.t('Play from {0}'),
    unplayable: vscode.l10n.t('This recording cannot be played.'),
    openInBrowser: vscode.l10n.t('Open in the browser'),
  };
  return `<!DOCTYPE html>
<html lang="${escapeAttribute(vscode.env.language)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(contentSecurityPolicy(nonce, webview.cspSource))}">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${asset('webview/main.css')}">
</head>
<body data-fonts="${asset('fonts')}" data-decoder="${asset('webview/decoder.js')}" data-strings="${escapeAttribute(JSON.stringify(strings))}">
<script nonce="${nonce}" src="${asset('webview/main.js')}"></script>
</body>
</html>`;
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
