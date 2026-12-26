/**
 * VS Code listens for keys on the webview's window, not in frames inside it. Without this, no VS Code
 * shortcut would work while the focus is in the book.
 */
export function forwardKeys(from: Document, to: Window): void {
  const forward = (event: KeyboardEvent) => {
    // VS Code turns Ctrl+C into a copy of the outer page's selection. Leave copying to the browser.
    if (isCopy(event)) return;
    const copy = new KeyboardEvent(event.type, {
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      repeat: event.repeat,
      isComposing: event.isComposing,
      bubbles: true,
      cancelable: true,
    });
    if (!to.document.body.dispatchEvent(copy)) event.preventDefault();
  };
  from.addEventListener('keydown', forward);
  from.addEventListener('keyup', forward);
}

function isCopy(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyC';
}
