/**
 * Some older Devanagari fonts, such as ITF Devanagari, have rules only for the first OpenType model ("deva") and name
 * the letter य among the forms below the base. For them Chromium moves the virama after the य, and भ्यो becomes भय्ो.
 * Without the features "vatu" and "blwf" the same fonts build भ्य, and also क्र and श्र, from their other rules.
 */
const REPAIR = '"vatu" 0, "blwf" 0';
const MARK = 'data-reader-conjuncts';

const INDIC = /[\u0900-\u0DFF]/;
const YA = /\u094D\u092F/;

/** Runs again when the fonts change: a repair for one font can harm another. */
export function repairConjuncts(doc: Document): void {
  for (const element of doc.querySelectorAll<HTMLElement>(`[${MARK}]`)) {
    const own = element.getAttribute(MARK);
    if (own) element.style.setProperty('font-feature-settings', own);
    else element.style.removeProperty('font-feature-settings');
    element.removeAttribute(MARK);
  }

  const elements = new Map<HTMLElement, { hasYa: boolean }>();
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue ?? '';
    const parent = walker.currentNode.parentElement;
    if (!parent || !INDIC.test(text)) continue;
    elements.set(parent, { hasYa: YA.test(text) || !!elements.get(parent)?.hasYa });
  }
  if (![...elements.values()].some(({ hasYa }) => hasYa)) return;

  // All measuring comes before the first change, so the chapter is laid out once.
  const probe = new Probe(doc);
  const found = [...elements].map(([element, { hasYa }]) => {
    const style = getComputedStyle(element);
    return { element, features: style.fontFeatureSettings, isBroken: hasYa && probe.isBroken(style) };
  });
  probe.remove();
  for (const { element, features, isBroken } of found) {
    if (isBroken) mark(element, features === 'normal' ? REPAIR : `${features}, ${REPAIR}`);
    // The setting is inherited, and other fonts and scripts need these features.
    else if (element.parentElement?.closest(`[${MARK}]`)) mark(element, features);
  }
}

function mark(element: HTMLElement, features: string): void {
  element.setAttribute(MARK, element.style.getPropertyValue('font-feature-settings'));
  element.style.setProperty('font-feature-settings', features);
}

/** Recognizes the fault by the width: a joined भ्य is narrower than the two whole letters. */
class Probe {
  readonly #box: HTMLElement;
  readonly #results = new Map<string, boolean>();

  constructor(doc: Document) {
    this.#box = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
    this.#box.style.cssText = 'all: initial; position: absolute; visibility: hidden; white-space: nowrap; font-size: 100px;';
    (doc.body ?? doc.documentElement).append(this.#box);
  }

  isBroken({ fontFamily, fontWeight, fontStyle }: CSSStyleDeclaration): boolean {
    const key = [fontFamily, fontWeight, fontStyle].join();
    let result = this.#results.get(key);
    if (result === undefined) {
      Object.assign(this.#box.style, { fontFamily, fontWeight, fontStyle });
      const whole = this.#width('\u092D\u092F', 'normal') - 1;
      result = this.#width('\u092D\u094D\u092F', 'normal') >= whole && this.#width('\u092D\u094D\u092F', REPAIR) < whole;
      this.#results.set(key, result);
    }
    return result;
  }

  remove(): void {
    this.#box.remove();
  }

  #width(text: string, features: string): number {
    this.#box.style.fontFeatureSettings = features;
    this.#box.textContent = text;
    return this.#box.getBoundingClientRect().width;
  }
}
