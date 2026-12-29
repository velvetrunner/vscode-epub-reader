/**
 * The policy of the webview page. The book's iframe inherits it, because it is loaded from a blob: URL.
 * Scripts run only with the nonce. Styles need 'unsafe-inline', or the book's own <style> elements and
 * style attributes would be ignored. The page reads the reader's own fonts from the extension's folder.
 * The only other network source is for recordings, and those of a book lose their address (src/webview/sanitize.ts):
 * the reader loads them when the person presses Play. So a book cannot call home.
 */
export function contentSecurityPolicy(nonce: string, extensionSource: string): string {
  return [
    `default-src 'none'`,
    `script-src 'nonce-${nonce}'`,
    `style-src ${extensionSource} 'unsafe-inline' blob:`,
    `font-src ${extensionSource} blob:`,
    `connect-src ${extensionSource}`,
    `img-src blob: data:`,
    `media-src blob: https:`,
    `frame-src blob:`,
    `form-action 'none'`,
    `base-uri 'none'`,
  ].join('; ');
}
