# EPUB Reader for VS Code

A distraction-free EPUB reader for books in Latin script, Bulgarian Cyrillic and Indic scripts, and for books with MathML. It runs in VS Code on the desktop and in the browser.

**Status:** early development. The current version opens a book, shows one chapter at a time and follows the links inside it. The left and right arrow keys change the chapter; Space and Page Up/Down do so at its edges. The plan is in [docs/adr](docs/adr/README.md).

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
