# Quiet EPUB Reader

<img src="https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/logo.png" alt="Quiet EPUB Reader logo" width="160">

A distraction-free EPUB reader for VS Code on desktop and VS Code for the Web, designed for Latin, Bulgarian Cyrillic, and Indic scripts as well as books with mathematical formulas.

> **На български:** Четец за EPUB книги, който не отвлича вниманието. Интерфейсът се показва на български, когато VS Code е на български. Книгите на български се изобразяват с българските форми на буквите, а търсенето различава „и“ от „й“. Отворете `.epub` файл от Explorer, с десен бутон и **Отвори с Quiet EPUB четец**, или чрез командата **EPUB: Отвори EPUB файл…**.

![Alice's Adventures in Wonderland on two pages, with the table of contents on the left](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/reading.png)

## Getting Started

Install the extension from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=velvetrunner.quiet-epub-reader), or from [Open VSX](https://open-vsx.org/extension/velvetrunner/quiet-epub-reader) for VSCodium and other editors that use that registry.

Open any `.epub` file directly from the VS Code Explorer, right-click it and choose **Open with Quiet EPUB Reader**, or run **EPUB: Open EPUB File…** from the Command Palette.

## Features

- **Flexible reading modes:** View EPUB 2 and EPUB 3 books as single or two-page spreads, or as a continuous chapter scroll, with configurable column width.
- **Reading progress:** Automatically saves your position per book and displays the printed page number and overall progress percentage in the status bar.
- **Themes:** Supports *Automatic*, *Light*, *Sepia*, and *Dark* modes. *Automatic* tracks the active VS Code theme, including high-contrast themes.
- **Inline notes:** Opens footnotes and endnotes in a non-disruptive overlay without losing your reading position.
- **Live table of contents:** Keeps a navigation outline synchronized with your current place in the book.
- **Full-book search:** Searches across the entire book and highlights matches in context.
- **Audio and video:** Plays recordings from the book or from the web, including AAC (`.m4a`) and Opus, which VS Code itself cannot decode. The sound goes on while you turn pages and chapters, with small controls at the bottom of the page.
- **Mathematical formulas:** Renders MathML and TeX expressions marked as formulas using STIX Two Math.
- **Typography support:** Uses embedded book fonts—including obfuscated fonts—or a compact built-in font set.
- **DRM notice:** Detects DRM-protected books and explains why they cannot be opened.

![A note open over a poem by Hristo Botev, on a sepia page](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/note.png)

## Keyboard, Mouse & Touch Navigation

Shortcuts below use Windows/Linux modifiers; on macOS, use `Cmd` where `Ctrl` is shown for navigation and search actions.

| Key | Paged Mode | Scroll Mode |
| --- | --- | --- |
| `→` / `←` | Next / previous page | Next / previous chapter |
| `Space` / `Shift+Space` | Next / previous page | Next / previous viewport |
| `Page Down` / `Page Up` | Next / previous page | Next / previous viewport |
| `Home` / `End` | Start / end of chapter | Start / end of chapter |
| `Ctrl+Home` / `Ctrl+End` | Start / end of book | Start / end of book |
| `Ctrl+Shift+O` | Open table of contents | Open table of contents |
| `Ctrl+F` | Search the whole book | Search the whole book |
| `F3` / `Shift+F3` | Next / previous search match | Next / previous search match |
| `Esc` | Close note or clear search marks | Close note or clear search marks |

With a mouse, a touchpad or a finger:

| Gesture | Paged Mode | Scroll Mode |
| --- | --- | --- |
| Swipe left / right (Magic Mouse, touchpad, touch screen) | Next / previous page | Next / previous chapter |
| Mouse wheel, or a swipe up / down on a Magic Mouse or touchpad | Next / previous page | Scroll; once more at the end or start of a chapter: next / previous chapter |
| Swipe up / down on a touch screen | — | Scroll; once more at the end or start of a chapter: next / previous chapter |
| Click in a side margin, or tap near a side of the page | Next / previous page | — |

To copy text, select it and press `Ctrl+C`, or right-click it and choose **Copy**.

In books that are read from right to left, the sideways directions in paged mode are reversed.

## Appearance

Run **EPUB: Appearance…** or click its button in the editor title bar to adjust colors, layout mode, font size, and fonts. These settings apply globally across books.

Embedded book fonts are preserved unless **Replace the typography of the book** is enabled. Text or accent colors with low contrast against the active background are automatically adjusted for readability.

## Search

Search matches whole letters as perceived by the reader rather than raw code-point substrings:

- Searching for `и` does not match `й`, as it is a distinct letter.
- In Indic scripts, search respects whole syllables: searching for `क` (*ka*) does not match inside `कि` (*ki*) or `क्ष` (*kṣa*).
- Searching for `राम` also matches `रामः`, because the trailing ending does not alter the preceding syllables.

Search is case-insensitive and ignores non-lexical marks such as Vedic accents, soft hyphens (`&shy;`), and invisible joiners. Content inside formulas is excluded from search.

![Search results in the Bhagavad Gita, marked in the text](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/search.png)

## Formulas

Native browser MathML rendering is complemented by the [W3C MathML polyfills](https://github.com/w3c/mathml-polyfills) where browser support is incomplete, and TeX formulas are rendered with STIX Two Math. Wide formulas scale down or can be scrolled horizontally using `Shift` + mouse wheel, or `Tab` and the arrow keys.

![Two integrals in a text about the Gaussian integral](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/formulas.png)

## Accessibility

All core interactions are accessible via keyboard. Screen readers receive announcements for printed page changes, chapter transitions while scrolling, opened note text, and search match counts. Language tags declared in the book are preserved so speech synthesizers can switch voices when the language changes.

## Privacy and Security

The extension makes no network requests on its own. Book content cannot access the network: a recording from the web shows the site that it comes from, and loads only when you press Play. Scripts embedded in books are never executed, and external links open in your browser only when clicked.

## Limitations

- Fixed-layout EPUBs open without reading/layout customization options.
- Media overlays (text highlighted along with a narration), user highlights, and personal annotations are not supported.
- Sound stops when the tab of the book is hidden. When you return, the recording is paused where it was.
- Film needs a format that VS Code can show, such as H.264 in `.mp4`. For a film from the web, AAC sound is silent in VS Code for the desktop.
- Continuous scrolling operates one chapter at a time.

## Development & Licensing

See [docs/develop.md](https://github.com/velvetrunner/vscode-epub-reader/blob/main/docs/develop.md) for build and development instructions. Licensed under the MIT License; third-party code and fonts are documented in [THIRD_PARTY_NOTICES.md](https://github.com/velvetrunner/vscode-epub-reader/blob/main/THIRD_PARTY_NOTICES.md).
