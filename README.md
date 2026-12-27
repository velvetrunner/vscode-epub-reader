# Quiet EPUB Reader

<img src="https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/logo.png" alt="" width="160">

A distraction-free EPUB reader for VS Code, made for books in Latin script, Bulgarian Cyrillic and Indic scripts, and for books with formulas. It works on the desktop and in VS Code for the Web.

![Alice's Adventures in Wonderland on two pages, with the table of contents on the left](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/reading.png)

Open an `.epub` file from the Explorer, or run *EPUB: Open EPUB File…* from the Command Palette.

## What it does

- Shows EPUB 2 and EPUB 3 books as pages, in one or two columns, or as a scroll. The column width is yours to choose.
- Remembers your place in each book, and shows the printed page and the percent in the status bar.
- Offers automatic, light, sepia and dark colors. *Automatic* follows the theme of VS Code, high contrast included.
- Opens footnotes and endnotes over the page, so you do not lose your place.
- Shows a table of contents that follows your reading.
- Searches the whole book.
- Shows MathML, and TeX where a book marks it as a formula, with STIX Two Math.
- Uses the fonts of the book, obfuscated ones included, or a small collection of its own.
- Tells you when a book is protected with DRM. It cannot open such books.

![A note open over a poem by Hristo Botev, on a sepia page](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/note.png)

## Keys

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

The mouse wheel and a click in the side margin also turn the page. On a Mac, use `Cmd` for the table of contents and the search.

## Appearance

*EPUB: Appearance…*, or its button in the title bar of the editor, opens the options for colors, layout, text size and fonts. They apply to all books.

A book with its own fonts keeps them, unless *Replace the typography of the book* is on. Colors that are hard to read on the chosen background get a darker or lighter shade.

## Search

The search finds whole letters, the way a reader sees them:

- Searching for `и` does not find `й`, which is another letter.
- In Indic scripts it finds whole syllables. Searching for `क` (*ka*) does not stop at `कि` (*ki*) or `क्ष` (*kṣa*).
- `राम` also finds `रामः`, because the ending does not change the syllables before it.

Capital and small letters are the same for the search. It also ignores signs that do not change the word: Vedic accents, soft hyphens and invisible joiners. Text inside formulas is not searched.

![Search results in the Bhagavad Gita, marked in the text](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/search.png)

## Formulas

The browser shows MathML itself, and the [polyfills of the W3C](https://github.com/w3c/mathml-polyfills) add what it lacks. A formula that is too wide gets smaller, or scrolls sideways with `Shift` and the wheel, or with `Tab` and the arrow keys.

![Two integrals in a text about the Gaussian integral](https://raw.githubusercontent.com/velvetrunner/vscode-epub-reader/main/docs/images/formulas.png)

## Accessibility

Everything works from the keyboard. A screen reader hears the printed page, the chapter and the percent after each page turn, a new chapter while scrolling, the text of an opened note, and the number of search results. The language that the book gives to its text is kept, so the voice can change with it.

## Privacy and security

The reader sends nothing anywhere. A book has no network access, and scripts in books never run. Links to the web open in your browser when you click them.

## Limits

- Books with a fixed layout open without the reading options.
- Audio in books, highlights and notes of your own are not supported.
- Scrolling goes through one chapter at a time.

## На български

Четец за EPUB книги, който не отвлича вниманието. Менютата му са на български, когато и VS Code е на български. Книгите на български се показват с българските форми на буквите, а търсенето различава „и“ от „й“. Отвори `.epub` файл от Explorer или с командата *EPUB: Отвори EPUB файл…*.

## Development

See [docs/develop.md](https://github.com/velvetrunner/vscode-epub-reader/blob/main/docs/develop.md). The licence is MIT. Third-party code and fonts are listed in [THIRD_PARTY_NOTICES.md](https://github.com/velvetrunner/vscode-epub-reader/blob/main/THIRD_PARTY_NOTICES.md).
