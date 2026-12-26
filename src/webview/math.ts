import createPolyfills from 'mathml-polyfills';

export const MATHML = 'http://www.w3.org/1998/Math/MathML';
const EPUB = 'http://www.idpf.org/2007/ops';
const XHTML = 'http://www.w3.org/1999/xhtml';

/** Formulas a little too wide for the column get smaller, but not below this part of their size. Wider ones scroll. */
const SMALLEST = 0.7;

/** The browser lays out a plain table better than the polyfill does. */
const TABLE = 'mtable:is([align], [rowalign], [columnalign], [rowspacing], [columnspacing], [rowlines], [columnlines], [frame], [framespacing], [equalrows], [equalcolumns], [columnwidth], [width], :has(> mlabeledtr), :has(> mtr:is([rowalign], [columnalign])), :has(> mtr > mtd:is([rowalign], [columnalign])))';

/** MathML that the browser does not support. */
const BEYOND_CORE = [
  TABLE,
  'menclose, mfenced, mglyph, ms, mstack, mlongdiv, mpadded, [mathvariant], [mathsize="small"], [mathsize="normal"], [mathsize="big"]',
  'mfrac[bevelled], mfrac[numalign], mfrac[denomalign], munder[align], mover[align], munderover[align], [subscriptshift], [superscriptshift]',
  '[lspace*="mathspace"], [rspace*="mathspace"], [linethickness="thin"], [linethickness="medium"], [linethickness="thick"]',
  'munder, mover, munderover',
].join(', ');

/** Repairs what books get wrong around MathML, before the browser sees it. */
export function prepareMath(doc: Document): void {
  // EPUB 3.0 let a book give MathML with an image for other readers. Only one of them should show.
  for (const choice of [...doc.getElementsByTagNameNS(EPUB, 'switch')]) {
    const cases = [...choice.children];
    const chosen = cases.find(item => item.localName === 'case' && item.getAttribute('required-namespace') === MATHML) ?? cases.find(item => item.localName === 'default');
    choice.replaceWith(...(chosen?.childNodes ?? []));
  }
  // <m:math>, and <math> without its namespace.
  for (const math of [...doc.querySelectorAll('math')]) {
    if (math.prefix || math.namespaceURI !== MATHML) math.replaceWith(plainMathML(math));
  }
  for (const link of doc.querySelectorAll('math [href]')) {
    link.setAttribute('tabindex', '0');
    link.setAttribute('role', 'link');
  }
}

function plainMathML(element: Element): Element {
  const copy = element.ownerDocument.createElementNS(MATHML, element.localName);
  for (const { namespaceURI, name, value } of element.attributes) {
    if (!/^xmlns(:|$)/.test(name)) copy.setAttributeNS(namespaceURI, name, value);
  }
  // HTML inside a formula, for example in <mtext>, stays as it is.
  const isMath = (child: Element) => child.prefix || child.namespaceURI === element.namespaceURI;
  for (const child of [...element.childNodes]) copy.append(child.nodeType === 1 && isMath(child as Element) ? plainMathML(child as Element) : child);
  return copy;
}

interface Formula {
  readonly element: MathMLElement;
  /** The formula as the book has it, when it needs the polyfills. They measure it, so every new size starts from here. */
  readonly source: Element | null;
  /** The formula got smaller, or scrolls. */
  fitted: boolean;
}

/** Shows the formulas of one loaded chapter: fills the gaps of the browser's MathML and fits them into the column. */
export class MathLayout {
  readonly #formulas: Formula[];
  readonly #frames: (() => void)[] = [];
  #polyfills: ReturnType<typeof createPolyfills> | undefined;
  #key = '';

  constructor(private readonly doc: Document) {
    this.#formulas = [...doc.querySelectorAll<MathMLElement>('math')]
      .filter(element => !element.parentElement?.closest('math'))
      .map(element => ({
        element,
        source: !element.hasAttribute('data-reader-tex') && element.querySelector(BEYOND_CORE) ? (element.cloneNode(true) as Element) : null,
        fitted: false,
      }));
  }

  get isEmpty(): boolean {
    return !this.#formulas.length;
  }

  /**
   * Lays out the formulas again when `key` changes. `key` stands for everything that their size depends on.
   * Tells whether it made new elements, which do not have the colors for the palette yet.
   */
  layout(key: string, columnWidth: number): boolean {
    if (this.isEmpty || key === this.#key) return false;
    this.#key = key;
    for (const formula of this.#formulas) {
      if (!formula.fitted) continue;
      formula.element.style.removeProperty('font-size');
      formula.element.removeAttribute('data-reader-wide');
      formula.element.removeAttribute('tabindex');
      formula.fitted = false;
    }
    const complex = this.#formulas.filter(({ source }) => source);
    this.#transform(complex, columnWidth);
    this.#fit(columnWidth);
    return complex.length > 0;
  }

  #fit(columnWidth: number): void {
    // A little less than the width, because the parts of a formula do not shrink evenly.
    const wide = this.#formulas.flatMap(formula => {
      const { width, available } = measure(formula.element, columnWidth);
      return width > available + 1 && available > 0 ? [{ formula, ratio: (available / width) * 0.98, size: fontSize(formula.element) }] : [];
    });
    const shrunk = wide.filter(({ ratio }) => ratio >= SMALLEST);
    for (const { formula, ratio, size } of shrunk) formula.element.style.setProperty('font-size', `${size * ratio}px`, 'important');
    this.#transform(
      shrunk.map(({ formula }) => formula).filter(({ source }) => source),
      columnWidth,
    );
    const still = shrunk.filter(({ formula }) => {
      const { width, available } = measure(formula.element, columnWidth);
      return width > available + 1;
    });
    for (const { formula } of wide) formula.fitted = true;
    for (const { formula } of [...wide.filter(({ ratio }) => ratio < SMALLEST), ...still]) {
      formula.element.setAttribute('data-reader-wide', '');
      formula.element.setAttribute('tabindex', '0');
    }
  }

  /**
   * The polyfills measure the page after every change. A box apart from the text keeps that cheap: the chapter
   * itself is laid out once, when the finished formulas go back.
   */
  #transform(formulas: Formula[], columnWidth: number): void {
    const { doc } = this;
    if (!formulas.length || !doc.body || !doc.head) return;
    this.#polyfills ??= this.#load();
    const sizes = formulas.map(({ element }) => fontSize(element));
    const box = doc.createElementNS(XHTML, 'div') as HTMLElement;
    box.style.cssText = `position: absolute; contain: strict; visibility: hidden; width: ${columnWidth}px; height: 100px; top: 0; left: 0;`;
    doc.body.append(box);
    try {
      formulas.forEach(({ element, source }, i) => {
        const copy = source?.cloneNode(true) as MathMLElement;
        copy.style.setProperty('font-size', `${sizes[i]}px`, 'important');
        box.replaceChildren(copy);
        try {
          this.#polyfills?.transform(copy);
          for (let round = 0; round < 3 && this.#frames.length; round++) for (const run of this.#frames.splice(0)) run();
          element.replaceChildren(...copy.childNodes);
        } catch (error) {
          // The browser still shows the parts that it knows.
          console.warn('a formula cannot be completed', error);
          if (source) element.replaceChildren(...source.cloneNode(true).childNodes);
        }
        this.#frames.length = 0;
      });
    } finally {
      box.remove();
    }
  }

  #load(): ReturnType<typeof createPolyfills> {
    const { doc } = this;
    const view = doc.defaultView as Window;
    const polyfills = createPolyfills(
      doc,
      { doNotRunTransformsOnPageLoad: false, addEventListener: () => undefined },
      element => view.getComputedStyle(element),
      callback => this.#frames.push(callback),
      callback => callback(),
      class {
        observe() {}
        disconnect() {}
      },
      class {},
      { define: () => undefined },
    );
    // Breaking lines hides formulas from the rest of the reader, and links would leave the book.
    polyfills._plugins.delete('math');
    polyfills._plugins.delete('math *[href]');
    polyfills._plugins.set('mfrac[bevelled]', bevelled);
    const table = polyfills._plugins.get('mtable');
    polyfills._plugins.delete('mtable');
    polyfills._plugins.set(TABLE, element => {
      if (/^\s*(axis|center)\s*$/i.test(element.getAttribute('align') ?? '')) element.removeAttribute('align');
      const done = table?.(element) ?? element;
      return done === element || done.hasAttribute('align') ? done : centered(done);
    });
    // Sums in columns are drawn in a shadow tree, where the styles of the page do not reach.
    polyfills._css += 'math, math * { font-family: "Reader Math", math; } :host * { border-color: currentColor !important; }';
    doc.head.append(polyfills.getCSSStyleSheet());
    return polyfills;
  }
}

/** The polyfill makes a grid that stands on its first row. A plain table around it puts its middle on the line. */
function centered(table: Element): Element {
  const { ownerDocument: doc } = table;
  const [outer, row, cell] = ['mtable', 'mtr', 'mtd'].map(name => doc.createElementNS(MATHML, name)) as [MathMLElement, MathMLElement, MathMLElement];
  cell.style.padding = '0';
  cell.append(table);
  row.append(cell);
  outer.append(row);
  return outer;
}

/** A slanted fraction. The polyfill leaves wide gaps around the stroke. */
function bevelled(fraction: Element): Element {
  const [above, below] = fraction.children;
  if (!above || !below || !/^(true|yes|1|)$/i.test(fraction.getAttribute('bevelled')?.trim() ?? '')) return fraction;
  const make = (name: string, ...children: (Element | string)[]) => {
    const element = fraction.ownerDocument.createElementNS(MATHML, name);
    element.append(...children);
    return element;
  };
  const stroke = make('mo', '/');
  for (const [name, value] of Object.entries({ stretchy: 'false', lspace: '0', rspace: '0' })) stroke.setAttribute(name, value);
  return make('mrow', make('msup', make('mrow'), above), stroke, make('msub', make('mrow'), below));
}

const fontSize = (element: Element) => parseFloat((element.ownerDocument.defaultView as Window).getComputedStyle(element).fontSize);

/** The width of a formula, and the width that it may have. */
function measure(math: Element, columnWidth: number): { width: number; available: number } {
  const view = math.ownerDocument.defaultView as Window;
  const range = math.ownerDocument.createRange();
  range.selectNodeContents(math);
  const { width } = range.getBoundingClientRect();
  if (width < 40) return { width, available: width };
  const inner = (element: Element) => {
    const style = view.getComputedStyle(element);
    return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  };
  const block = (element: Element | null) => {
    while (element?.parentElement && /^(inline|contents)$/.test(view.getComputedStyle(element).display)) element = element.parentElement;
    return element;
  };
  // A table grows with the formula in it, so the table is what has to fit.
  const table = math.closest('table');
  if (table) {
    const container = block(table.parentElement);
    const excess = table.getBoundingClientRect().width - Math.min(columnWidth, container ? inner(container) : columnWidth);
    return { width, available: excess > 1 ? Math.max(width - excess, width * 0.3) : width };
  }
  const container = block(math.parentElement);
  return { width, available: Math.min(columnWidth, container ? inner(container) : columnWidth) };
}
