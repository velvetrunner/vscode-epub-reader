# EPUB Reader for VS Code

A distraction-free EPUB reader for books in Latin script, Bulgarian Cyrillic and Indic scripts, and for books with MathML. It runs in VS Code on the desktop and in the browser.

**Status:** early development. The reader shows a book as pages (one or two columns) or as a scroll, has a table of contents, opens notes over the page, shows formulas, searches the whole book, and remembers the place. The plan is in [docs/adr](docs/adr/README.md).

## Read

| Key | Pages | Scrolling |
| --- | --- | --- |
| `→` `←` | next, previous page | next, previous chapter |
| `Space`, `Shift+Space`, `Page Down`, `Page Up` | next, previous page | next, previous screen |
| `Home` `End` | start, end of the chapter | start, end of the chapter |
| `Ctrl+Home` `Ctrl+End` | start, end of the book | start, end of the book |
| `Ctrl+Shift+O` | table of contents | table of contents |
| `Ctrl+F` | search the whole book | search the whole book |
| `F3` `Shift+F3` | next, previous result | next, previous result |
| `Esc` | close the note, remove the marks of the search | close the note, remove the marks of the search |

The mouse wheel and a click in the side margin also turn the page. *EPUB: Appearance…* in the Command Palette, or the button in the title bar of the editor, opens the options for colors, layout, text size and fonts. They apply to all books.

A book without its own fonts uses the font chosen there. A book with fonts keeps them, unless *Replace the typography of the book* is on. Colors that are hard to read on the chosen background get a darker or lighter shade.

The table of contents is a tree beside the book that follows the reading. Footnotes and endnotes open over the page. The reader recognizes them by the EPUB and ARIA markup, and by plain superscript links. `<aside>` footnotes are left out of the main text.

Formulas use STIX Two Math. The browser shows MathML itself, and the [polyfills of the W3C](https://github.com/w3c/mathml-polyfills) add what it lacks. TeX becomes MathML where a book marks it as a formula: in an element for formulas, or in a chapter that loads MathJax or KaTeX. A formula that is too wide gets smaller, or scrolls sideways with `Shift` and the wheel, or with `Tab` and the arrow keys.

The search ignores case, soft hyphens, zero-width joiners and Vedic accents. A match never splits a letter from its marks, or an akshara: `क` finds neither `कि` nor `क्ष`. Formulas are not searched.

A screen reader hears the printed page, the chapter and the percent after each page turn, a new chapter while scrolling, the text of an opened note, and the number of results of a search.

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
