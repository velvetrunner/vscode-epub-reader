import { DEVANAGARI, FLOWS, FONTS, PALETTES, RANGES, type Appearance } from '../shared/appearance';
import type { Strings } from '../shared/protocol';

/** The dialog with the options for the appearance. It is built from native controls, so the keyboard works as in WAI-ARIA. */
export class AppearancePanel {
  readonly element = document.createElement('dialog');
  readonly #sync: (() => void)[] = [];

  constructor(
    private appearance: Appearance,
    private readonly strings: Strings,
    /** `final` is false while a slider is being dragged. */
    private readonly changed: (appearance: Appearance, final: boolean) => void,
    closed: () => void,
  ) {
    const { element } = this;
    element.className = 'appearance';
    const heading = document.createElement('h2');
    heading.id = 'appearance-title';
    heading.textContent = strings.appearance;
    element.setAttribute('aria-labelledby', heading.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = strings.close;
    close.addEventListener('click', () => element.close());
    const header = document.createElement('header');
    header.append(heading, close);

    element.append(
      header,
      this.#radios('palette', strings.palette, PALETTES, { auto: strings.auto, light: strings.light, sepia: strings.sepia, dark: strings.dark }),
      this.#radios('flow', strings.layout, FLOWS, { pages: strings.pages, scroll: strings.scroll }),
      this.#radios('columns', strings.columns, [1, 2], { 1: strings.oneColumn, 2: strings.twoColumns }, ({ flow }) => flow === 'pages'),
      this.#slider('width', strings.width, value => strings.em.replace('{0}', String(value))),
      this.#slider('size', strings.size, value => strings.percent.replace('{0}', String(value))),
      this.#slider('lineHeight', strings.lineHeight, value => (value / 100).toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 1 })),
      this.#radios('font', strings.font, FONTS, { serif: 'Source Serif', sans: 'Source Sans', humanist: 'Ysabeau' }),
      this.#radios('devanagari', strings.devanagari, DEVANAGARI, { system: strings.system, tiro: 'Tiro Devanagari' }),
      this.#switch('override', strings.override, strings.overrideHint),
    );
    // A click beside the dialog lands on the dialog element itself, which fills none of its own box.
    element.addEventListener('click', event => {
      if (event.target !== element) return;
      const box = element.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) element.close();
    });
    element.addEventListener('close', closed);
    this.update(appearance);
  }

  toggle(): void {
    if (this.element.open) return this.element.close();
    this.element.showModal();
    this.element.querySelector<HTMLInputElement>('input:checked')?.focus();
  }

  update(appearance: Appearance): void {
    this.appearance = appearance;
    for (const sync of this.#sync) sync();
  }

  #set(change: Partial<Appearance>, final = true): void {
    this.update({ ...this.appearance, ...change });
    this.changed(this.appearance, final);
  }

  #radios<K extends 'palette' | 'flow' | 'columns' | 'font' | 'devanagari'>(
    key: K,
    title: string,
    options: readonly Appearance[K][],
    labels: Record<Appearance[K], string>,
    enabled: (appearance: Appearance) => boolean = () => true,
  ): HTMLElement {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = title;
    const row = document.createElement('div');
    row.className = 'options';
    group.append(legend, row);
    for (const option of options) {
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = key;
      input.value = String(option);
      input.addEventListener('change', () => this.#set({ [key]: option } as Partial<Appearance>));
      this.#sync.push(() => {
        input.checked = this.appearance[key] === option;
        group.disabled = !enabled(this.appearance);
      });
      const label = document.createElement('label');
      label.append(input, labels[option]);
      row.append(label);
    }
    return group;
  }

  #slider(key: 'size' | 'lineHeight' | 'width', title: string, format: (value: number) => string): HTMLElement {
    const { min, max, step } = RANGES[key];
    const input = document.createElement('input');
    input.type = 'range';
    input.id = `appearance-${key}`;
    Object.assign(input, { min: String(min), max: String(max), step: String(step) });
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = title;
    const value = document.createElement('span');
    value.className = 'value';
    value.setAttribute('aria-hidden', 'true');
    input.addEventListener('input', () => this.#set({ [key]: Number(input.value) }, false));
    input.addEventListener('change', () => this.#set({ [key]: Number(input.value) }));
    this.#sync.push(() => {
      const text = format(this.appearance[key]);
      input.value = String(this.appearance[key]);
      input.setAttribute('aria-valuetext', text);
      value.textContent = text;
    });
    const row = document.createElement('div');
    row.className = 'slider';
    row.append(label, value, input);
    return row;
  }

  #switch(key: 'override', title: string, hint: string): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-describedby', `appearance-${key}-hint`);
    input.addEventListener('change', () => this.#set({ [key]: input.checked }));
    this.#sync.push(() => {
      input.checked = this.appearance[key];
    });
    const label = document.createElement('label');
    label.append(input, title);
    const description = document.createElement('p');
    description.id = `appearance-${key}-hint`;
    description.className = 'hint';
    description.textContent = hint;
    const row = document.createElement('div');
    row.className = 'switch';
    row.append(label, description);
    return row;
  }
}
