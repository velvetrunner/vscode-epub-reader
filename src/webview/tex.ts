import temml from 'temml';
import { MATHML } from './math';

const XHTML = 'http://www.w3.org/1999/xhtml';
/** Classes that converters give to elements with nothing but TeX: Pandoc, CKEditor, PyMdown and others. */
const MARKED = '.math, .math-tex, .arithmatex, .tex, .latex, .tex2jax_process, tex-math';
const TEX_SCRIPT = 'script[type^="math/tex"], script[type^="math/latex"]';
const NOT_TEXT = 'script, style, title, code, pre, kbd, samp, textarea, math, svg, .tex2jax_ignore, .mathjax_ignore, .nokatex';
const DEFINITION = /\\(?:(?:re)?newcommand|providecommand|def|gdef|let|DeclareMathOperator)(?![a-z])/i;

const ENVIRONMENT = String.raw`\\begin\{(equation|align|alignat|gather|multline|eqnarray|displaymath|math)(\*?)\}[\s\S]+?\\end\{\1\2\}`;
const DISPLAY = String.raw`\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|${ENVIRONMENT}`;
const INLINE = String.raw`\\\([\s\S]+?\\\)`;
/** A reference to an equation needs no delimiters. */
const REFERENCE = String.raw`\\(?:eq)?ref\{[^{}]+\}`;
const DOLLAR = String.raw`(?<![\\$])\$(?!\s)(?:\\.|[^$\\])+?(?<!\s)\$(?!\d)`;
const WHOLE = new RegExp(`^(?:${DISPLAY}|${INLINE}|${DOLLAR})$`);

interface Tex {
  readonly source: string;
  readonly display: boolean;
}

/**
 * Turns the TeX of a chapter into MathML, as MathJax or KaTeX would, because scripts never run here. Only where the
 * chapter says that it is a formula: in an element for formulas, or in a chapter that loads MathJax or KaTeX.
 * Dollars and backslashes in any other text stay as they are.
 */
export function convertTex(doc: Document): void {
  if (!doc.body) return;
  const scripts = [...doc.querySelectorAll('script')].filter(script => !script.matches(TEX_SCRIPT));
  const config = scripts.map(script => `${script.getAttribute('src') ?? ''} ${script.textContent}`).join('\n');
  const rendered = /mathjax|katex/i.test(config);
  const formulas: Formulas = new Formulas(doc, /katex/i.test(config) || /\btags\s*:\s*['"](ams|all)|autoNumber\s*:\s*['"](ams|all)/i.test(config));

  for (const script of doc.querySelectorAll(TEX_SCRIPT)) {
    const preview = script.previousElementSibling;
    if (preview?.matches('.MathJax_Preview, .MathJax, .MathJax_Display')) preview.remove();
    formulas.replace(script, { source: script.textContent ?? '', display: /mode\s*=\s*display/.test(script.getAttribute('type') ?? '') });
  }
  for (const element of doc.body.querySelectorAll(MARKED)) {
    const tex = markedTex(element);
    if (tex) formulas.fill(element, tex);
  }
  if (rendered) {
    const dollars = /\[\s*\\?["']\$\\?["']\s*,\s*\\?["']\$\\?["']\s*\]|left\s*:\s*["']\$["']/.test(config);
    formulas.search(new RegExp([DISPLAY, INLINE, REFERENCE, ...(dollars ? [DOLLAR] : [])].join('|'), 'g'));
  }
  formulas.finish();
}

/** The formula of an element that holds only TeX, or null. */
function markedTex(element: Element): Tex | null {
  const text = element.textContent?.trim() ?? '';
  if (!text || element.childElementCount || element.closest('math, svg, code, pre')) return null;
  if (WHOLE.test(text)) return unwrap(text);
  // Pandoc for KaTeX leaves out the delimiters, but says which kind of formula it is.
  if (element.matches('.math.inline, .math.display, tex-math')) return { source: text, display: element.matches('.display') };
  return null;
}

function unwrap(text: string): Tex {
  if (/^\\(eq)?ref/.test(text)) return { source: text, display: false };
  if (text.startsWith('\\begin')) return { source: text.replace(/^\\begin\{(displaymath|math)\}([\s\S]*)\\end\{\1\}$/, '$2'), display: !text.startsWith('\\begin{math}') };
  if (text.startsWith('$') && !text.startsWith('$$')) return { source: text.slice(1, -1), display: false };
  return { source: text.slice(2, -2), display: !text.startsWith('\\(') };
}

class Formulas {
  readonly #parser = new DOMParser();
  /** What \newcommand and similar define counts for the rest of the chapter. */
  readonly #macros: Record<string, unknown> = {};
  #count = 0;

  constructor(
    private readonly doc: Document,
    /** Whether the environments that LaTeX numbers get numbers. MathJax does it only when asked. */
    private readonly numbered: boolean,
  ) {}

  replace(element: Element, tex: Tex): void {
    const nodes = this.#convert(tex);
    if (nodes) return element.replaceWith(...nodes);
    // The script would be invisible, so show the source.
    const code = this.doc.createElementNS(XHTML, 'code');
    code.textContent = tex.source.trim();
    element.replaceWith(code);
  }

  fill(element: Element, tex: Tex): void {
    const nodes = this.#convert(tex);
    if (nodes) element.replaceChildren(...nodes);
  }

  search(pattern: RegExp): void {
    const texts: Text[] = [];
    const walker = this.doc.createTreeWalker(this.doc.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (/[\\$]/.test(node.data) && !node.parentElement?.closest(NOT_TEXT)) texts.push(node);
    }
    for (const node of texts) {
      const parts: (Node | string)[] = [];
      let end = 0;
      for (const match of node.data.matchAll(pattern)) {
        const nodes = this.#convert(unwrap(match[0]));
        if (!nodes) continue;
        parts.push(node.data.slice(end, match.index), ...nodes);
        end = match.index + match[0].length;
      }
      if (end) node.replaceWith(...parts, node.data.slice(end));
    }
  }

  /** Numbers the equations, and fills in the references to them. */
  finish(): void {
    if (!this.#count) return;
    for (const math of this.doc.querySelectorAll('math[data-reader-tex]:not([display=block])')) keepPunctuation(math);
    let number = 0;
    const labels = new Map<string, string>();
    for (const place of this.doc.querySelectorAll('.tml-eqn')) {
      if (!this.numbered) continue;
      place.textContent = `(${++number})`;
    }
    for (const label of this.doc.querySelectorAll('.tml-label')) {
      const row = label.closest('[id]');
      const tag = row?.querySelector('.tml-tag, .tml-eqn')?.textContent;
      if (row && tag) labels.set(row.id, tag);
    }
    for (const reference of this.doc.querySelectorAll('a.tml-ref')) {
      const tag = (labels.get(reference.getAttribute('href')?.slice(1) ?? '') ?? '(?)').replace(/^\((.*)\)$/, '$1');
      const text = reference.matches('.tml-eqref') ? `(${tag})` : tag;
      if (reference.closest('math')) reference.append(this.doc.createElementNS(MATHML, 'mtext'));
      (reference.firstElementChild ?? reference).textContent = text;
    }
  }

  /** The nodes for a formula: none for one that only defines commands, null for one that has an error. */
  #convert({ source, display }: Tex): Node[] | null {
    let rest = source.trim();
    try {
      if (DEFINITION.test(rest)) rest = this.#define(rest);
      if (!rest) return [];
      // Long formulas in the text may break after an operator, as in TeX.
      const html = temml.renderToString(rest, { displayMode: display, throwOnError: true, macros: this.#macros, wrap: display ? 'none' : 'tex' });
      const { body } = this.#parser.parseFromString(html, 'text/html');
      const math = body.querySelector('math');
      // A reference alone is a link and not a formula.
      const element = math ?? body.querySelector('a');
      if (!element) return null;
      math?.setAttribute('data-reader-tex', rest);
      this.#count++;
      return [this.doc.importNode(element, true)];
    } catch {
      return null;
    }
  }

  /** A definition replaces an earlier one. Temml wants another command for that. */
  #preamble(definition: string): Record<string, unknown> {
    const macros = { ...this.#macros };
    try {
      return temml.definePreamble(definition, { macros });
    } catch (error) {
      if (!definition.startsWith('\\newcommand')) throw error;
      return temml.definePreamble(definition.replace('\\newcommand', '\\renewcommand'), { macros });
    }
  }

  /** Takes the definitions out of a formula. */
  #define(source: string): string {
    let rest = '';
    let at = 0;
    while (at < source.length) {
      const next = source.slice(at).search(DEFINITION);
      if (next < 0) break;
      const start = at + next;
      const end = definitionEnd(source, start);
      const text = source
        .slice(start, end)
        .replace(/^\\(?:renewcommand|providecommand)/i, '\\newcommand')
        .replace(/^\\DeclareMathOperator(\*?)\s*(\{[^}]*\}|\\[a-z]+)\s*(\{[\s\S]*\})$/i, '\\newcommand$2{\\operatorname$1$3}');
      Object.assign(this.#macros, this.#preamble(text));
      rest += source.slice(at, start);
      at = end;
    }
    return (rest + source.slice(at)).trim();
  }
}

/** A formula that takes several lines is as wide as the column, so a full stop after it would stay alone on the next line. */
function keepPunctuation(math: Element): void {
  if (math.childElementCount < 2) return;
  let place: Element = math;
  while (!place.nextSibling && place.parentElement?.matches(`span, ${MARKED}`)) place = place.parentElement;
  const next = place.nextSibling;
  if (next?.nodeType !== Node.TEXT_NODE) return;
  const [punctuation] = /^[.,;:!?)\]»”’]+/.exec(next.nodeValue ?? '') ?? [];
  if (!punctuation) return;
  const text = math.ownerDocument.createElementNS(MATHML, 'mtext');
  text.textContent = punctuation;
  math.lastElementChild?.append(text);
  next.nodeValue = (next.nodeValue ?? '').slice(punctuation.length);
}

/** A definition ends with its last group: \newcommand{\R}[1]{…}, \def\R#1{…}, \let\a\b. */
function definitionEnd(source: string, start: number): number {
  const head = /^\\[a-z]+\*?\s*/i.exec(source.slice(start))?.[0] ?? '';
  let at = start + head.length;
  if (/^\\let/.test(head)) return at + (/^\\(?:[a-z]+|.)\s*=?\s*(?:\\(?:[a-z]+|.)|.)/i.exec(source.slice(at))?.[0].length ?? 0);
  // The name is in braces, or alone.
  if (source[at] === '{') at = groupEnd(source, at);
  else at += /^\\(?:[a-z]+|.)/i.exec(source.slice(at))?.[0].length ?? 0;
  const body = source.indexOf('{', at);
  return body < 0 ? source.length : groupEnd(source, body);
}

function groupEnd(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return i + 1;
  }
  return source.length;
}
