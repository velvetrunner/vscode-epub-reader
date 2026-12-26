/**
 * WebKit does not dispatch events in a frame without allow-scripts (https://bugs.webkit.org/show_bug.cgi?id=218086).
 * There the CSP and the sanitizer alone keep the book's scripts from running.
 */
const isWebKit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);

/** The sandbox of every frame that shows content of a book. */
export const SANDBOX = isWebKit ? 'allow-same-origin allow-scripts' : 'allow-same-origin';
