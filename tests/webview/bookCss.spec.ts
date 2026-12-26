import { expect, test } from '@playwright/test';
import { adaptCss } from '../../src/webview/bookCss';

const cases: [string, string][] = [
  ['p{font-size:12pt}', 'p{font-size:calc(16px * var(--reader-scale))}'],
  ['p { font-size: 1.2em; margin: 12px }', 'p { font-size: 1.2em; margin: 12px }'],
  ['p { font: italic 20px/1.5 "Fira Medium" }', 'p { font: italic calc(20px * var(--reader-scale))/1.5 "Fira Medium", var(--reader-font) }'],
  ['p { font: 1em serif }', 'p { font: 1em var(--reader-font) }'],
  ['p { font-family: Gentium, "Noto Serif", serif !important; }', 'p { font-family: Gentium, "Noto Serif", var(--reader-font) !important; }'],
  ['h1 { font-family: Fira, sans-serif }', 'h1 { font-family: Fira, sans-serif }'],
  ['code { font-family: monospace }', 'code { font-family: monospace }'],
  ['@font-face { font-family: Medium; src: url(a.ttf) } p { color: red }', '@font-face { font-family: Medium; src: url(a.ttf) } p { color: red }'],
  ['h1 { page-break-before: always; page-break-after: avoid; -epub-hyphens: none }', 'h1 { break-before: column; break-after: avoid; hyphens: none }'],
  ['div { break-before: avoid-page }', 'div { break-before: avoid-page }'],
  ['img { height: 50vh; background: url("9vw.png") }', 'img { height: calc(50 * var(--reader-vh)); background: url("9vw.png") }'],
  ['a:hover { color: red }', 'a:hover { color: red }'],
  ['/* 12px */ @media (min-width: 40vw) { p { font-size: small } }', ' @media (min-width: 40vw) { p { font-size: calc(13px * var(--reader-scale)) } }'],
];
for (const [css, expected] of cases) test(css, () => expect(adaptCss(css)).toBe(expected));
