# Development

```sh
npm ci
npm test              # the webview page in Chromium
npm run test:desktop  # VS Code for the desktop (on Linux without a display: xvfb-run -a npm run test:desktop)
npm run test:web      # VS Code for the Web
npm run package       # builds quiet-epub-reader.vsix
```

`npx playwright install chromium` is needed once before the first test. The desktop test downloads VS Code, unless `VSCODE_EXECUTABLE` names an installed one.

To try the package: Extensions view → `…` → *Install from VSIX…*, then open an `.epub` file. The decisions behind the code are in [adr](adr/README.md).

## Website

The page at <https://quietreader.ivan.place/> is the folder [site](../site). `npm run site` builds its one script, which includes the search of the extension (`src/webview/fold.ts`), and `npx esbuild --servedir=site` then shows the page. The *Site* workflow publishes each change on `main`. It needs this once: *Settings → Pages → Source: GitHub Actions*.

The address is written in `index.html`, `robots.txt` and `sitemap.xml`, and the domain is set under *Settings → Pages → Custom domain*. `404.html` expects the page at the root of its domain. The fonts are subsets from [Fontsource](https://fontsource.org), and `stix-two-math-formula.woff2` holds only the signs of the formula on the page.

## Security

Three independent layers keep scripts in books from running: a nonce-only `script-src`, a sandboxed frame without `allow-scripts`, and a sanitizer.

## Release

1. Raise `version` in `package.json` and `package-lock.json`, describe the change in `CHANGELOG.md`, and merge to `main`.
2. Run the *Publish* workflow from the Actions tab of GitHub. It publishes to the stores that are chosen there.

The workflow needs this once:

- **Visual Studio Marketplace:** a [Trusted Publishing policy](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#secure-automated-publishing-to-visual-studio-marketplace) for the publisher, with this repository and the workflow `publish.yml`. No token is stored.
- **Open VSX:** a [trusted publisher](https://github.com/eclipse/openvsx/wiki/Trusted-Publishing) for the extension, with this repository and the workflow `publish.yml`, added under [Settings → Trusted Publishers](https://open-vsx.org/user-settings/trusted-publishers). No token is stored.

The package can also be uploaded by hand on the [publisher page](https://marketplace.visualstudio.com/manage) of the Marketplace.
