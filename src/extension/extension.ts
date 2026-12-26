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
    vscode.commands.registerCommand('epubReader.appearance', () => provider.show('showAppearance')),
    vscode.commands.registerCommand('epubReader.largerText', () => provider.changeSize(1)),
    vscode.commands.registerCommand('epubReader.smallerText', () => provider.changeSize(-1)),
    vscode.commands.registerCommand('epubReader.openFile', openFile),
  );
}

async function openFile(): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: true,
    openLabel: vscode.l10n.t('Open book'),
    filters: { [vscode.l10n.t('EPUB books')]: ['epub'] },
  });
  for (const uri of picked ?? []) {
    await vscode.commands.executeCommand('vscode.openWith', uri, EpubEditorProvider.viewType, { preview: false });
  }
}
