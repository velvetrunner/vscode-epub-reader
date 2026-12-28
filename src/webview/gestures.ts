/** 1 is forward: the content moves left or up, as when the scroll offset grows. */
export type Direction = 1 | -1;

export interface Swipe {
  readonly axis: 'x' | 'y';
  readonly direction: Direction;
}

/** After such a pause, in milliseconds, the next event of the wheel begins a new gesture. */
const PAUSE = 120;
/** A turning wheel with notches counts again after this time without a pause. */
const NOTCH_REPEAT = 500;
/** A second swipe can begin this long after the first one was used, while the first still glides. */
const SECOND_SWIPE = 250;

/**
 * Makes gestures out of wheel events. A wheel with notches sends one event for each notch. A touchpad and a Magic Mouse
 * send a stream of small steps, which goes on by inertia for a second or more after the fingers are lifted. The whole
 * stream is one gesture, unless it becomes clearly faster again or turns back: then the person has swiped once more.
 */
export class WheelGesture {
  #x = 0;
  #y = 0;
  #last = -Infinity;
  #used: Swipe | undefined;
  #usedAt = -Infinity;
  /** The gesture may not be used any more. */
  #spent = false;
  #speed = 0;
  #peak = 0;
  #low = Infinity;
  #back = 0;
  /** The latest event began a gesture. */
  begins = false;
  /** How long the wheel rested before this gesture. */
  rest = Infinity;
  notched = false;

  add(event: WheelEvent): void {
    const { x, y } = wheelDelta(event);
    // The time of the event itself: while a chapter loads, events wait. Each document counts from its own start.
    const now = event.timeStamp + (event.view?.performance ?? performance).timeOrigin;
    const gap = now - this.#last;
    this.#last = now;
    this.notched = isNotch(event);
    const pause = this.notched ? gap >= 80 || now - this.#usedAt >= NOTCH_REPEAT : gap >= PAUSE;
    this.begins = pause || (!this.notched && this.#swipesAgain(x, y, now));
    if (this.begins) {
      this.rest = pause ? gap : 0;
      this.#x = this.#y = this.#speed = this.#peak = this.#back = 0;
      this.#low = Infinity;
      this.#spent = false;
      this.#used = undefined;
    }
    this.#x += x;
    this.#y += y;
    this.#speed = this.#speed * 0.7 + Math.hypot(x, y) * 0.3;
    this.#peak = Math.max(this.#peak, this.#speed);
    // The speed has to fall before it can grow again.
    if (this.#speed < this.#peak / 2) this.#low = Math.min(this.#low, this.#speed);
  }

  /** The swipe, once for each gesture, when it is at least `distance` long and clearly along one axis. */
  take(distance: number, slant = 1): Swipe | null {
    if (this.#spent) return null;
    const x = Math.abs(this.#x);
    const y = Math.abs(this.#y);
    const long = Math.max(x, y);
    if (!long || (long < distance && !this.notched) || Math.min(x, y) * slant > long) return null;
    const axis = x > y ? 'x' : 'y';
    this.#used = { axis, direction: (axis === 'x' ? this.#x : this.#y) > 0 ? 1 : -1 };
    this.#usedAt = this.#last;
    this.#spent = true;
    return this.#used;
  }

  /** The rest of this gesture does nothing. */
  spend(): void {
    this.#spent = true;
  }

  /** The fingers, or their inertia, still move the wheel. */
  get isMoving(): boolean {
    return performance.timeOrigin + performance.now() - this.#last < PAUSE;
  }

  /** Events were lost while a chapter was loading. What comes right after it still belongs to the same gesture. */
  hold(): void {
    this.#last = performance.timeOrigin + performance.now();
    this.#spent = true;
  }

  #swipesAgain(x: number, y: number, now: number): boolean {
    if (!this.#spent || now - this.#usedAt < SECOND_SWIPE) return false;
    if (this.#used) {
      const along = (this.#used.axis === 'x' ? x : y) * this.#used.direction;
      this.#back = along < 0 ? this.#back - along : 0;
      if (this.#back >= 20) return true;
    }
    const speed = this.#speed * 0.7 + Math.hypot(x, y) * 0.3;
    return speed > this.#low * 2.5 + 4;
  }
}

/** Shift turns a wheel sideways. Some systems do it themselves. */
export function wheelDelta({ deltaX, deltaY, shiftKey }: WheelEvent): { x: number; y: number } {
  return shiftKey && !deltaX ? { x: deltaY, y: 0 } : { x: deltaX, y: deltaY };
}

/**
 * Chromium and Safari still give the old `wheelDelta`: 120 for each notch. For a touchpad it is only the distance times
 * three. On a Mac the distance of a slow notch is just 4, so it cannot tell them apart.
 */
function isNotch(event: WheelEvent): boolean {
  // Not in pixels, but in lines or pages.
  if (event.deltaMode !== 0) return true;
  const old = (event as WheelEvent & { wheelDelta?: number }).wheelDelta ?? 0;
  const distance = Math.abs(event.deltaY) || Math.abs(event.deltaX);
  return old !== 0 && old % 120 === 0 && Math.abs(Math.abs(old) - 3 * distance) > 1;
}

export interface Touch {
  /** The browser has nothing to scroll here. If it tried, the next tap after a fast swipe would only stop the scrolling. */
  isOurs(): boolean;
  swiped(swipe: Swipe): void;
}

/**
 * Listens for swipes with one finger. `start` is called when the finger touches the screen. Touch events, unlike pointer
 * events, go on also while the browser scrolls.
 */
export function listenForSwipes(target: Document | HTMLElement, start: (target: Element) => Touch): void {
  let from: { id: number; x: number; y: number; touch: Touch } | undefined;
  const on = (type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel', listener: (event: TouchEvent) => void) =>
    target.addEventListener(type, listener as EventListener, { passive: type !== 'touchmove' });
  on('touchstart', event => {
    const finger = event.touches[0];
    // Two fingers zoom.
    from = event.touches.length === 1 && finger ? { id: finger.identifier, x: finger.clientX, y: finger.clientY, touch: start(event.target as Element) } : undefined;
  });
  on('touchmove', event => {
    if (event.cancelable && from?.touch.isOurs()) event.preventDefault();
  });
  on('touchcancel', () => (from = undefined));
  on('touchend', event => {
    const finger = [...event.changedTouches].find(({ identifier }) => identifier === from?.id);
    if (!from || !finger) return;
    const { x, y, touch } = from;
    from = undefined;
    const left = x - finger.clientX;
    const up = y - finger.clientY;
    const long = Math.max(Math.abs(left), Math.abs(up));
    if (long < 40 || Math.min(Math.abs(left), Math.abs(up)) * 1.5 > long) return;
    const axis = Math.abs(left) > Math.abs(up) ? 'x' : 'y';
    touch.swiped({ axis, direction: (axis === 'x' ? left : up) > 0 ? 1 : -1 });
  });
}

/** The element at or around the target that can still scroll in this direction. */
export function scrollerAt(target: EventTarget | null, axis: 'x' | 'y', direction: Direction): Element | null {
  for (let element = target as Element | null; element; element = element.parentElement) if (canScroll(element, axis, direction)) return element;
  return null;
}

export function canScroll(element: Element, axis: 'x' | 'y', direction: Direction): boolean {
  const most = axis === 'x' ? element.scrollWidth - element.clientWidth : element.scrollHeight - element.clientHeight;
  if (most <= 1) return false;
  const style = getComputedStyle(element);
  const overflow = axis === 'x' ? style.overflowX : style.overflowY;
  const isRoot = element === element.ownerDocument.scrollingElement;
  if (!/auto|scroll/.test(overflow) && !(isRoot && overflow === 'visible')) return false;
  const offset = axis === 'x' ? element.scrollLeft : element.scrollTop;
  // From right to left the offsets are negative.
  const least = axis === 'x' && style.direction === 'rtl' ? -most : 0;
  return direction === 1 ? offset < least + most - 1 : offset > least + 1;
}
