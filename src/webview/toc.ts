import type { TocItem } from '../vendor/foliate-js/epub';
import type { Strings } from '../shared/protocol';

interface Node {
  readonly item: TocItem;
  readonly element: HTMLLIElement;
  readonly parent: Node | null;
  readonly children: Node[];
}

const TYPING_PAUSE = 700;

/** The table of contents beside the book: a tree that follows the WAI-ARIA keyboard pattern. */
export class ContentsPanel {
  readonly element = document.createElement('nav');
  readonly #roots: Node[];
  readonly #nodes = new Map<TocItem, Node>();
  #current: Node | null = null;
  #focused: Node | undefined;
  #typed = '';
  #typedAt = 0;

  constructor(
    items: readonly TocItem[],
    language: string | null,
    strings: Strings,
    private readonly events: { go(item: TocItem): void; leave(): void; toggled(open: boolean): void },
  ) {
    const { element } = this;
    element.className = 'side';
    element.hidden = true;
    const heading = document.createElement('h2');
    heading.id = 'contents-title';
    heading.textContent = strings.contents;
    element.setAttribute('aria-labelledby', heading.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = strings.close;
    close.addEventListener('click', () => this.toggle(false));
    const header = document.createElement('header');
    header.append(heading, close);
    element.append(header);

    const tree = document.createElement('ul');
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-labelledby', heading.id);
    if (language) tree.lang = language;
    this.#roots = items.map(item => this.#build(item, null));
    tree.append(...this.#roots.map(node => node.element));
    if (this.#roots.length) element.append(tree);
    else {
      const empty = document.createElement('p');
      empty.textContent = strings.noContents;
      element.append(empty);
    }
    tree.addEventListener('keydown', event => this.#onKey(event));
    tree.addEventListener('click', event => this.#onClick(event));
    element.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (this.#covers()) this.toggle(false);
      else events.leave();
    });
    const [first] = this.#roots;
    if (first) this.#makeFocusable(first);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** `focus` moves the focus into the panel, or back to the book. */
  toggle(open = !this.open, focus = true): void {
    if (open === this.open) return;
    this.element.hidden = !open;
    this.events.toggled(open);
    if (!open) return focus ? this.events.leave() : undefined;
    this.#reveal();
    if (focus) (this.#focused?.element ?? this.element.querySelector('button'))?.focus();
  }

  /** Marks the entry where the reader is. */
  follow(item: TocItem | null): void {
    const node = (item && this.#nodes.get(item)) ?? null;
    if (node === this.#current) return;
    this.#current?.element.removeAttribute('aria-current');
    this.#current = node;
    if (!node) return;
    node.element.setAttribute('aria-current', 'location');
    // Leave the tree alone while the person is moving through it.
    if (!this.element.contains(document.activeElement)) this.#reveal();
  }

  #reveal(): void {
    const node = this.#current;
    if (!node) return;
    for (let parent = node.parent; parent; parent = parent.parent) this.#expand(parent, true);
    this.#makeFocusable(node);
    if (this.open) node.element.firstElementChild?.scrollIntoView({ block: 'nearest' });
  }

  #build(item: TocItem, parent: Node | null): Node {
    const element = document.createElement('li');
    const node: Node = { item, element, parent, children: [] };
    this.#nodes.set(item, node);
    element.setAttribute('role', 'treeitem');
    element.tabIndex = -1;
    const label = document.createElement('span');
    label.id = `contents-${this.#nodes.size}`;
    label.textContent = item.label?.trim() || '…';
    // Without this the name of an entry would include all entries under it.
    element.setAttribute('aria-labelledby', label.id);
    const row = document.createElement('div');
    row.className = 'row';
    const marker = document.createElement('span');
    marker.className = 'marker';
    marker.setAttribute('aria-hidden', 'true');
    row.append(marker, label);
    element.append(row);
    if (item.subitems?.length) {
      const group = document.createElement('ul');
      group.setAttribute('role', 'group');
      node.children.push(...item.subitems.map(child => this.#build(child, node)));
      group.append(...node.children.map(child => child.element));
      element.append(group);
      this.#expand(node, false);
    }
    return node;
  }

  #expand(node: Node, open: boolean): void {
    if (!node.children.length) return;
    node.element.setAttribute('aria-expanded', String(open));
  }

  #expanded = (node: Node) => node.element.getAttribute('aria-expanded') === 'true';

  #makeFocusable(node: Node): void {
    if (this.#focused) this.#focused.element.tabIndex = -1;
    this.#focused = node;
    node.element.tabIndex = 0;
  }

  #focus(node: Node | null | undefined): void {
    if (!node) return;
    this.#makeFocusable(node);
    node.element.focus({ preventScroll: true });
    node.element.firstElementChild?.scrollIntoView({ block: 'nearest' });
  }

  #visible(nodes: readonly Node[] = this.#roots): Node[] {
    return nodes.flatMap(node => [node, ...(this.#expanded(node) ? this.#visible(node.children) : [])]);
  }

  #activate(node: Node): void {
    if (!node.item.href) return this.#expand(node, !this.#expanded(node));
    if (this.#covers()) this.toggle(false);
    this.events.go(node.item);
  }

  /** In a narrow editor the panel lies over the book. */
  #covers(): boolean {
    return getComputedStyle(this.element).position === 'absolute';
  }

  #nodeOf(target: EventTarget | null): Node | undefined {
    const element = (target as Element | null)?.closest('[role=treeitem]');
    return [...this.#nodes.values()].find(node => node.element === element);
  }

  #onClick(event: MouseEvent): void {
    const node = this.#nodeOf(event.target);
    if (!node) return;
    this.#makeFocusable(node);
    if ((event.target as Element).closest('.marker') && node.children.length) this.#expand(node, !this.#expanded(node));
    else this.#activate(node);
  }

  #onKey(event: KeyboardEvent): void {
    const node = this.#focused;
    if (!node || event.ctrlKey || event.metaKey || event.altKey) return;
    const visible = this.#visible();
    const at = visible.indexOf(node);
    const open = this.#expanded(node);
    switch (event.key) {
      case 'ArrowDown':
        this.#focus(visible[at + 1]);
        break;
      case 'ArrowUp':
        this.#focus(visible[at - 1]);
        break;
      case 'Home':
        this.#focus(visible[0]);
        break;
      case 'End':
        this.#focus(visible.at(-1));
        break;
      case 'ArrowRight':
        if (open) this.#focus(node.children[0]);
        else this.#expand(node, true);
        break;
      case 'ArrowLeft':
        if (open) this.#expand(node, false);
        else this.#focus(node.parent);
        break;
      case 'Enter':
      case ' ':
        this.#activate(node);
        break;
      case '*':
        for (const sibling of node.parent?.children ?? this.#roots) this.#expand(sibling, true);
        break;
      default:
        if (event.key.length !== 1) return;
        this.#focus(this.#search(event.key, visible, at));
    }
    event.preventDefault();
  }

  /** Typing the start of a title moves to it. */
  #search(letter: string, visible: Node[], at: number): Node | undefined {
    const now = performance.now();
    this.#typed = now - this.#typedAt < TYPING_PAUSE ? this.#typed + letter : letter;
    this.#typedAt = now;
    const wanted = this.#typed.toLocaleLowerCase();
    // One letter goes to the next match, more letters can also keep the current one.
    const from = at + (this.#typed.length === 1 ? 1 : 0);
    const order = [...visible.slice(from), ...visible.slice(0, from)];
    return order.find(node => node.item.label?.trim().toLocaleLowerCase().startsWith(wanted));
  }
}
