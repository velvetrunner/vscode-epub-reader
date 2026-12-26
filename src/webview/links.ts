const XLINK = 'http://www.w3.org/1999/xlink';

/** The link at the target of an event: <a> in text and in pictures, or any part of a formula with a href. */
export function linkAt(target: EventTarget | null): { link: Element; href: string } | null {
  const element = target as Element | null;
  const link = element?.closest?.('a') ?? element?.closest?.('math [href]');
  const href = link?.getAttribute('href') ?? link?.getAttributeNS(XLINK, 'href');
  return link && href ? { link, href } : null;
}

/** The browser follows only its own links with Enter, and not those in formulas. */
export function clickWithEnter(event: KeyboardEvent): void {
  const link = (event.target as Element | null)?.closest?.('math [href]');
  if (event.key !== 'Enter' || !link) return;
  event.preventDefault();
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}
