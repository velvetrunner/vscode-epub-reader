/** The menu of VS Code gets this from the frame. It hides Cut and Paste, and its own Copy, which cannot see into the frame. */
const CONTEXT = JSON.stringify({ preventDefaultContextMenuItems: true, epubReaderSelection: true });

const hasSelection = (doc: Document) => !!doc.getSelection()?.toString().trim();

/** Which document the latest menu was opened in. */
let latest: Document | undefined;

/** VS Code does not hear a right click in a nested frame. When some text is selected, this opens its menu there. */
export function offerCopy(doc: Document, frame: HTMLIFrameElement): void {
  frame.dataset['vscodeContext'] = CONTEXT;
  doc.addEventListener('contextmenu', event => {
    if (event.defaultPrevented || !hasSelection(doc)) return;
    event.preventDefault();
    latest = doc;
    const { left, top } = frame.getBoundingClientRect();
    const init = { clientX: event.clientX + left, clientY: event.clientY + top, button: event.button, bubbles: true, cancelable: true };
    frame.dispatchEvent(new MouseEvent('contextmenu', init));
  });
}

/** Copies the selected text as Ctrl+C does, with its formatting. Returns the plain text when the browser does not allow that. */
export function copySelection(): string | null {
  const doc = latest;
  if (!doc?.defaultView || !hasSelection(doc)) return null;
  // The browser copies only from the focused document.
  doc.defaultView.focus();
  return doc.execCommand('copy') ? null : doc.getSelection()!.toString();
}
