/** Messages between the extension and the webview. */
export type ToWebview =
  | { type: 'open'; data: Uint8Array }
  | { type: 'unreadable'; reason: string };

export type ToExtension =
  | { type: 'ready' }
  | { type: 'openExternal'; url: string };

/** Localized strings that the webview needs, passed in the page itself. */
export interface Strings {
  opening: string;
  unreadable: string;
  invalid: string;
  notEpub: string;
  protected: string;
  protectedBy: string;
}
