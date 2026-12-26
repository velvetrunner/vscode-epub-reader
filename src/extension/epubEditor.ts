import * as vscode from 'vscode';
import { contentSecurityPolicy } from '../shared/csp';
import type { Strings, ToExtension, ToWebview } from '../shared/protocol';

export class EpubEditorProvider implements vscode.CustomReadonlyEditorProvider {
  static readonly viewType = 'epubReader.book';

  constructor(private readonly extensionUri: vscode.Uri) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => undefined };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
    const { webview } = panel;
    const assets = vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview');
    webview.options = { enableScripts: true, enableForms: false, localResourceRoots: [assets] };

    // The page asks for the book each time it loads, also when a hidden tab is shown again.
    webview.onDidReceiveMessage(async (message: ToExtension) => {
      switch (message.type) {
        case 'ready':
          await webview.postMessage(await readBook(document.uri));
          break;
        case 'openExternal':
          await openExternal(message.url);
          break;
      }
    });
    webview.html = pageHtml(webview, assets);
  }
}

async function readBook(uri: vscode.Uri): Promise<ToWebview> {
  try {
    // The desktop gives a Node.js Buffer, which VS Code would send to the webview as JSON. Copy it to a plain Uint8Array.
    return { type: 'open', data: new Uint8Array(await vscode.workspace.fs.readFile(uri)) };
  } catch (error) {
    return { type: 'unreadable', reason: error instanceof Error ? error.message : String(error) };
  }
}

/** The URL comes from the book, so only ordinary web and mail links leave the reader. */
async function openExternal(url: string): Promise<void> {
  if (!URL.canParse(url) || !['http:', 'https:', 'mailto:'].includes(new URL(url).protocol)) return;
  await vscode.env.openExternal(vscode.Uri.parse(url, true));
}

function pageHtml(webview: vscode.Webview, assets: vscode.Uri): string {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(assets, name)).toString();
  const strings: Strings = {
    opening: vscode.l10n.t('Opening the book…'),
    unreadable: vscode.l10n.t('This file could not be read: {0}'),
    invalid: vscode.l10n.t('This book could not be opened: {0}'),
    notEpub: vscode.l10n.t('This file is not an EPUB book.'),
    protected: vscode.l10n.t('This book is protected with DRM, so it cannot be shown here. Read it in the app of the store it comes from.'),
    protectedBy: vscode.l10n.t('This book is protected with DRM ({0}), so it cannot be shown here. Read it in the app of the store it comes from.'),
  };
  return `<!DOCTYPE html>
<html lang="${escapeAttribute(vscode.env.language)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(contentSecurityPolicy(nonce, webview.cspSource))}">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${asset('main.css')}">
</head>
<body data-strings="${escapeAttribute(JSON.stringify(strings))}">
<script nonce="${nonce}" src="${asset('main.js')}"></script>
</body>
</html>`;
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
