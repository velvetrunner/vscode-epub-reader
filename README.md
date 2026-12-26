# EPUB Reader for VS Code

A distraction-free EPUB reader for books in Latin script, Bulgarian Cyrillic and Indic scripts, and for books with MathML. It runs in VS Code on the desktop and in the browser.

**Status:** early development. The reader shows a book as pages (one or two columns) or as a scroll, follows its links, and remembers the place. A table of contents, notes, formulas and search are next; the plan is in [docs/adr](docs/adr/README.md).

## Read

| Key | Pages | Scrolling |
| --- | --- | --- |
| `→` `←` | next, previous page | next, previous chapter |
| `Space`, `Shift+Space`, `Page Down`, `Page Up` | next, previous page | next, previous screen |
| `Home` `End` | start, end of the chapter | start, end of the chapter |
| `Ctrl+Home` `Ctrl+End` | start, end of the book | start, end of the book |

The mouse wheel and a click in the side margin also turn the page. *EPUB: Appearance…* in the Command Palette, or the button in the title bar of the editor, opens the options for colors, layout, text size and fonts. They apply to all books.

A book without its own fonts uses the font chosen there. A book with fonts keeps them, unless *Replace the typography of the book* is on. Colors that are hard to read on the chosen background get a darker or lighter shade.

## Develop

```sh
npm ci
npm test              # the webview page in Chromium
npm run test:desktop  # VS Code for the desktop (on Linux without a display: xvfb-run -a npm run test:desktop)
npm run test:web      # VS Code for the Web
npm run package       # builds epub-reader.vsix
```

`npx playwright install chromium` is needed once before the first test. The desktop test downloads VS Code, unless `VSCODE_EXECUTABLE` names an installed one.

To try the package: Extensions view → `…` → *Install from VSIX…*, then open an `.epub` file.

## Security

Scripts in books never run. Three independent layers see to it: a nonce-only `script-src`, a sandboxed frame without `allow-scripts`, and a sanitizer. A book has no network access.

## Licence

MIT. Third-party code is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
