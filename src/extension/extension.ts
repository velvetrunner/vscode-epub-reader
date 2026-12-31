import * as vscode from 'vscode';
import { EpubEditorProvider } from './epubEditor';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new EpubEditorProvider(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(EpubEditorProvider.viewType, provider),
    vscode.commands.registerCommand('epubReader.contents', () => provider.show('toggleContents')),
    vscode.commands.registerCommand('epubReader.search', () => provider.show('showSearch')),
    vscode.commands.registerCommand('epubReader.nextResult', () => provider.step('nextResult')),
    vscode.commands.registerCommand('epubReader.previousResult', () => provider.step('previousResult')),
    vscode.commands.registerCommand('epubReader.playPause', () => provider.step('playPause')),
    vscode.commands.registerCommand('epubReader.copy', () => provider.step('copy')),
    vscode.commands.registerCommand('epubReader.appearance', () => provider.show('showAppearance')),
    vscode.commands.registerCommand('epubReader.largerText', () => provider.changeSize(1)),
    vscode.commands.registerCommand('epubReader.smallerText', () => provider.changeSize(-1)),
    vscode.commands.registerCommand('epubReader.openFile', pickBooks),
    vscode.commands.registerCommand('epubReader.openWith', openSelected),
  );
}

async function pickBooks(): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: true,
    openLabel: vscode.l10n.t('Open book'),
    filters: { [vscode.l10n.t('EPUB books')]: ['epub'] },
  });
  await openBooks(picked ?? []);
}

/** The Explorer passes the clicked file and the whole selection, which can hold other files and folders. */
async function openSelected(clicked: vscode.Uri, selected: vscode.Uri[] = [clicked]): Promise<void> {
  const books: vscode.Uri[] = [];
  for (const uri of selected) {
    if (!/\.epub$/i.test(uri.path)) continue;
    const { type } = await vscode.workspace.fs.stat(uri);
    if (!(type & vscode.FileType.Directory)) books.push(uri);
  }
  await openBooks(books);
}

async function openBooks(uris: vscode.Uri[]): Promise<void> {
  for (const uri of uris) {
    await vscode.commands.executeCommand('vscode.openWith', uri, EpubEditorProvider.viewType, { preview: false });
  }
}
