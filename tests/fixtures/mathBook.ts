import { customBook, xhtml } from './books';

const M = 'xmlns="http://www.w3.org/1998/Math/MathML"';
export const inline = (body: string, attributes = '') => `<math ${M} ${attributes}>${body}</math>`;
export const block = (body: string, attributes = '') => inline(body, `display="block" ${attributes}`);
const row = (...cells: string[]) => `<mtr>${cells.map(cell => `<mtd>${cell}</mtd>`).join('')}</mtr>`;
const n = (value: number | string) => `<mn>${value}</mn>`;
const i = (name: string) => `<mi>${name}</mi>`;
const o = (sign: string) => `<mo>${sign}</mo>`;

const MATHML = `<h1>MathML</h1>
<p>Тази глава има само формули, които браузърът показва сам. Решенията на ${inline(`<msup>${i('x')}${n(2)}</msup>${o('+')}${i('p')}${i('x')}${o('+')}${i('q')}${o('=')}${n(0)}`)} са:</p>
${block(`<msub>${i('x')}<mrow>${n(1)}${o(',')}${n(2)}</mrow></msub>${o('=')}<mfrac><mrow>${o('−')}${i('p')}${o('±')}<msqrt><msup>${i('p')}${n(2)}</msup>${o('−')}${n(4)}${i('q')}</msqrt></mrow>${n(2)}</mfrac>`)}
<p>Интеграл, сума и граница, с думи вътре във формулата:</p>
${block(`<msubsup>${o('∫')}${n(0)}${o('∞')}</msubsup><msup>${i('e')}<mrow>${o('−')}<msup>${i('x')}${n(2)}</msup></mrow></msup><mspace width="0.17em"/>${i('d')}${i('x')}${o('=')}<mfrac><msqrt>${i('π')}</msqrt>${n(2)}</mfrac><mtext>, а също и </mtext><munderover>${o('∑')}<mrow>${i('k')}${o('=')}${n(1)}</mrow>${o('∞')}</munderover><mfrac>${n(1)}<msup>${i('k')}${n(2)}</msup></mfrac>${o('=')}<mfrac><msup>${i('π')}${n(2)}</msup>${n(6)}</mfrac>`)}
<p>Матрица:</p>
${block(`${i('A')}${o('=')}<mrow>${o('(')}<mtable>${row(i('a'), i('b'))}${row(i('c'), i('d'))}</mtable>${o(')')}</mrow>`)}`;

const BEYOND = `<h1>MathML извън Core</h1>
<p>Браузърът не познава тези елементи и атрибути. Четецът ги допълва.</p>
<p>Ограждане и зачеркване (menclose):</p>
${block(`<menclose notation="box">${i('a')}${o('+')}${i('b')}</menclose>${o(',')}<menclose notation="circle">${i('x')}</menclose>${o(',')}<menclose notation="roundedbox">${i('y')}${o('+')}${n(1)}</menclose>${o(',')}<menclose notation="updiagonalstrike">${n(24)}</menclose>${o(',')}<menclose notation="longdiv">${n(1234)}</menclose>${o(',')}<menclose notation="northeastarrow">${i('v')}${o('+')}${i('w')}</menclose>`, 'id="menclose"')}
<p>Скоби (mfenced):</p>
${block(`${i('f')}<mfenced open="[" close=")" separators=";">${i('a')}${i('b')}<mfrac>${n(1)}${n(2)}</mfrac></mfenced>`, 'id="mfenced"')}
<p>Наклонена дроб (bevelled) ${inline(`<mfrac bevelled="true">${i('a')}${i('b')}</mfrac>`, 'id="bevelled"')} и букви (mathvariant): ${inline(`<mi mathvariant="fraktur">G</mi>${o('⊂')}<mi mathvariant="double-struck">R</mi>${o(',')}<mi mathvariant="bold">v</mi>${o(',')}<mi mathvariant="script">L</mi>`, 'id="variant"')}.</p>
<p>Таблица с линии и подравняване (mtable):</p>
${block(`<mtable columnlines="solid none" rowlines="solid dashed" frame="solid" columnalign="left center right">${row(i('n'), `<msup>${i('n')}${n(2)}</msup>`, `<msup>${n(2)}${i('n')}</msup>`)}${row(n(1), n(1), n(2))}${row(n(12), n(144), n(4096))}</mtable>`, 'id="lines"')}
<p>Номерирано уравнение (mlabeledtr):</p>
${block(`<mtable><mlabeledtr id="eq"><mtd><mtext>(1)</mtext></mtd><mtd>${i('E')}${o('=')}${i('m')}<msup>${i('c')}${n(2)}</msup></mtd></mlabeledtr></mtable>`, 'id="labeled"')}
<p>Събиране в колона (mstack):</p>
${block(`<mstack>${n(424)}<msrow>${o('+')}${n(33)}</msrow><msline/>${n(457)}</mstack>`, 'id="stack"')}`;

const TEX = `<h1>TeX</h1>
<p>Тази глава няма MathML, а само TeX. Скриптовете на книгата не се изпълняват, затова четецът превръща формулите сам.</p>
<p>Формула в текста: \\(\\zeta(s) = \\sum_{n=1}^{\\infty} n^{-s}\\), а <code>\\(x\\)</code> в код остава, както и цена от $5 или $10.</p>
<div>\\[\\newcommand{\\R}{\\mathbb{R}} \\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert} f\\colon \\R^n \\to \\R, \\qquad f(x) = \\norm{x}^2\\]</div>
<p>Команда от предишната формула: \\(\\norm{y} \\in \\R\\).</p>
<div>\\begin{equation} \\label{cauchy} \\oint_\\gamma f(z)\\,dz = 0 \\end{equation}</div>
<div>\\begin{align} (a+b)^2 &amp;= a^2 + 2ab + b^2 \\\\ (a-b)^2 &amp;= a^2 - 2ab + b^2 \\end{align}</div>
<p>Уравнение \\eqref{cauchy} е теоремата на Коши: \\(\\eqref{cauchy}\\).</p>
<p>Зачеркване и рамка: \\(\\frac{\\cancel{x}\\,y}{\\cancel{x}} = \\boxed{y}\\), \\(\\mathscr{L}, \\mathcal{L}, \\vec{v}, \\hat{a}, f'\\).</p>
<p>С грешка остава текстът: \\(\\frac{1}{\\).</p>
<p id="long">Дълга формула в текста се пренася на нов ред: \\(1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 + 13 + 14 + 15 + 16 + 17 + 18 + 19 + 20 = 210\\).</p>`;
const MATHJAX = `<script>window.MathJax = { tex: { tags: 'ams' } };</script><script src="mathjax/tex-chtml.js"></script>`;

const sum = (count: number) => Array.from({ length: count }, (_, k) => `<msup><mrow>${o('(')}<msub>${i('x')}${n(k + 1)}</msub>${o('−')}${i('μ')}${o(')')}</mrow>${n(2)}</msup>`).join(o('+'));
const WIDE = `<h1>Широки формули</h1>
<p>Формула, малко по-широка от колоната, става по-дребна:</p>
${block(`${i('S')}${o('=')}${sum(7)}`, 'id="shrinks"')}
<p>Много широката се превърта настрани (с мишката или с Tab и стрелките):</p>
${block(`${i('S')}${o('=')}${sum(24)}`, 'id="scrolls"')}
<table id="table"><tr><td>${block(`${i('S')}${o('=')}${sum(7)}`)}</td><td>(2)</td></tr></table>`;

const IMAGES = `<h1>Формули като изображения</h1>
<p>Черна картина с прозрачен фон <img id="line" src="line.svg" alt="корен от x"/> се вижда и в тъмните палитри. Цветната <img id="color" src="color.svg" alt="цветен кръг"/> остава същата.</p>`;
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40" viewBox="0 0 60 40">${body}</svg>`;

/** A book with formulas of every kind that the reader handles. Its text is ours, so it can also be given for trial. */
export function mathBook(): Uint8Array {
  const chapters: [string, string, string, string?][] = [
    ['c1.xhtml', 'MathML', MATHML],
    ['c2.xhtml', 'MathML извън Core', BEYOND],
    ['c3.xhtml', 'TeX', TEX, MATHJAX],
    ['c4.xhtml', 'Широки формули', WIDE],
    ['c5.xhtml', 'Формули като изображения', IMAGES],
  ];
  return customBook({
    metadata: '<dc:identifier id="id">urn:vscode-epub-reader:formulas</dc:identifier><dc:title>Пробна книга с формули</dc:title><dc:language>bg</dc:language>',
    items: [
      { path: 'nav.xhtml', properties: 'nav', resource: true, data: xhtml('Съдържание', `<nav epub:type="toc"><ol>${chapters.map(([path, title]) => `<li><a href="${path}">${title}</a></li>`).join('')}</ol></nav>`) },
      ...chapters.map(([path, title, body, head]) => ({ path, data: xhtml(title, body, head) })),
      { path: 'style.css', type: 'text/css', resource: true, data: 'h1 { font-size: 1.4em; } #table { margin: 1em 0; }' },
      { path: 'line.svg', type: 'image/svg+xml', resource: true, data: svg('<path d="M5 25l6-3 8 13L30 6h25M38 16l12 16M50 16L38 32" fill="none" stroke="#000" stroke-width="2.5"/>') },
      { path: 'color.svg', type: 'image/svg+xml', resource: true, data: svg('<circle cx="30" cy="20" r="15" fill="#a01030"/>') },
    ],
  });
}
