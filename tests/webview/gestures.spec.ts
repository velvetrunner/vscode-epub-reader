import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { Appearance } from '../../src/shared/appearance';
import { WheelGesture } from '../../src/webview/gestures';
import { customBook, xhtml, type Item } from '../fixtures/books';
import { chapterShown, openInPage, progress } from './page';

// The wheel alone, with streams like those of a Mac.

type Step = [dx: number, dy: number, after?: number];

/** Counts the turned pages. A touchpad reports the old wheelDelta as three times the distance. */
function turns(steps: Step[], wheelDelta = (delta: number) => -3 * delta, distance = 30): string {
  const wheel = new WheelGesture();
  let now = 1000;
  let result = '';
  for (const [deltaX, deltaY, after = 16] of steps) {
    now += after;
    wheel.add({ deltaX, deltaY, deltaMode: 0, shiftKey: false, timeStamp: now, view: null, wheelDelta: wheelDelta(deltaY || deltaX) } as unknown as WheelEvent);
    const swipe = wheel.take(distance);
    if (swipe) result += swipe.direction === 1 ? '>' : '<';
  }
  return result;
}

/** A swipe: the fingers speed up and slow down a little, with some noise, and then the inertia fades. */
function swipe(peak: number, inertia = true): number[] {
  const noise = [1, 0.8, 1.15, 0.9, 1.1, 0.85];
  const fingers = [0.1, 0.25, 0.5, 0.8, 1, 0.95, 0.9, 0.85].map((part, i) => part * peak * noise[i % 6]!);
  const glide: number[] = [];
  if (inertia) for (let speed = peak * 0.85; speed >= 1; speed *= 0.955) glide.push(speed);
  return [...fingers, ...glide].map(delta => Math.max(1, Math.round(delta)));
}
const sideways = (deltas: number[], sign = 1): Step[] => deltas.map(delta => [sign * delta, 0]);
const down = (deltas: number[]): Step[] => deltas.map(delta => [0, delta]);

test('wheel: a swipe with its inertia is one page, gentle or strong', () => {
  for (const peak of [8, 20, 60, 150, 300]) {
    expect(turns(sideways(swipe(peak))), `peak ${peak}`).toBe('>');
    expect(turns(sideways(swipe(peak), -1)), `peak -${peak}`).toBe('<');
    expect(turns(down(swipe(peak))), `down ${peak}`).toBe('>');
  }
});

test('wheel: a second swipe counts while the first still glides', () => {
  const first = sideways(swipe(100)).slice(0, 45);
  expect(turns([...first, ...sideways(swipe(100))])).toBe('>>');
  expect(turns([...first, ...sideways(swipe(100), -1)])).toBe('><');
  expect(turns([...first, [1, 0, 200], ...sideways(swipe(40))])).toBe('>>');
});

test('wheel: a finger that only rests on the mouse turns nothing', () => {
  expect(turns([[1, 0], [0, 1], [-1, 0], [2, 1], [1, 0, 500], [3, 0], [0, -2]])).toBe('');
});

test('wheel: each notch counts, also when its distance is small', () => {
  // Chromium on a Mac: a slow notch is 4 pixels long.
  expect(turns([[0, 4.000244140625, 300], [0, 4.000244140625, 300], [0, -4.000244140625, 300]], delta => -Math.sign(delta) * 120)).toBe('>><');
  expect(turns([[0, 100, 300], [0, 100, 300]], delta => -Math.sign(delta) * 120)).toBe('>>');
});

// The whole reader.

const text = (chapter: number, count: number) => Array.from({ length: count }, (_, i) => `<p>${chapter}.${i} ${'Железният път към Витоша минава през стари градини. '.repeat(5)}</p>`).join('');
const chapter = (n: number, count: number, extra = '', head = ''): Item => ({ path: `c${n}.xhtml`, data: xhtml(`${n}`, `<h1>Глава ${n}</h1>${extra}${text(n, count)}`, head) });
const book = (page: Page) => page.frameLocator('iframe.book');
const left = (page: Page) => book(page).locator('html').evaluate(root => root.scrollLeft / root.clientWidth);
const top = (page: Page) => book(page).locator('html').evaluate(root => root.scrollTop);
const open = async (page: Page, appearance: Partial<Appearance> = {}, extra = '', head = '') => {
  await openInPage(page, customBook({ items: [chapter(1, 40, extra, head), chapter(2, 40), chapter(3, 1)] }), { appearance });
  await chapterShown(page, 'Глава 1');
  await expect(page.locator('dialog')).toBeAttached();
};

test.describe('touch', () => {
  test.use({ viewport: { width: 800, height: 900 }, hasTouch: true });
  let cdp: CDPSession;
  test.beforeEach(async ({ page }) => void (cdp = await page.context().newCDPSession(page)));

  const drag = async (from: [number, number], to: [number, number]) => {
    const point = ([x, y]: [number, number]) => [{ x, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from) });
    for (let i = 1; i <= 8; i++) {
      await new Promise(resolve => setTimeout(resolve, 16));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point([from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  test('pages: swipes and taps near the sides turn them', async ({ page }) => {
    await open(page);
    await drag([600, 400], [300, 420]);
    await expect.poll(() => left(page)).toBe(1);
    await drag([600, 400], [300, 420]);
    await expect.poll(() => left(page)).toBe(2);
    await drag([300, 400], [600, 380]);
    await expect.poll(() => left(page)).toBe(1);
    // On the text, not in the margin. After a swipe as fast as this, Chromium would keep the tap for itself.
    await page.touchscreen.tap(700, 400);
    await expect.poll(() => left(page)).toBe(2);
    await page.touchscreen.tap(100, 400);
    await expect.poll(() => left(page)).toBe(1);
    // Up and down, too short, or in the middle: nothing.
    await drag([400, 600], [410, 200]);
    await drag([400, 400], [380, 400]);
    await page.touchscreen.tap(400, 400);
    await page.waitForTimeout(200);
    expect(await left(page)).toBe(1);
  });

  test('pages: a mouse still turns them only from the margins', async ({ page }) => {
    await open(page);
    await page.mouse.click(700, 400);
    await page.waitForTimeout(100);
    expect(await left(page)).toBe(0);
    await page.mouse.click(795, 400);
    await expect.poll(() => left(page)).toBe(1);
  });

  test('pages: from right to left the swipes are reversed', async ({ page }) => {
    await open(page, {}, '', '<style>body { direction: rtl }</style>');
    await drag([300, 400], [600, 400]);
    await expect.poll(() => left(page)).toBe(-1);
  });

  test('pages: something wide scrolls first', async ({ page }) => {
    await open(page, {}, `<pre id="wide" style="overflow: auto; white-space: pre; height: 100px">${'дълъг ред '.repeat(30)}</pre>`);
    const wide = book(page).locator('#wide');
    const { y } = (await wide.boundingBox())!;
    await drag([350, y + 30], [50, y + 30]);
    await expect.poll(() => wide.evaluate(element => element.scrollLeft)).toBeGreaterThan(100);
    expect(await left(page)).toBe(0);
  });

  test('scroll: a finger scrolls, and leads to another chapter sideways and past the end', async ({ page }) => {
    await open(page, { flow: 'scroll' });
    await drag([400, 700], [400, 300]);
    await expect.poll(() => top(page)).toBeGreaterThan(200);
    await chapterShown(page, 'Глава 1');
    await drag([600, 400], [300, 400]);
    await chapterShown(page, 'Глава 2');
    await drag([400, 300], [400, 700]);
    await chapterShown(page, 'Глава 1');
    // Back at the end of the chapter.
    await expect.poll(() => top(page)).toBeGreaterThan(1000);
    await drag([400, 700], [400, 300]);
    await chapterShown(page, 'Глава 2');
    await expect.poll(() => top(page)).toBe(0);
  });
});

test.describe('wheel in the reader', () => {
  test.use({ viewport: { width: 800, height: 900 } });
  /** Events as from a Magic Mouse. Those of Playwright always say that they come from a wheel with notches. */
  const stream = (page: Page, dx: number, dy: number, count: number) =>
    page.evaluate(
      async ([deltaX, deltaY, count]) => {
        let kept = 0;
        for (let i = 0; i < count; i++) {
          const view = document.querySelector<HTMLIFrameElement>('iframe.book')!.contentWindow as Window & typeof globalThis;
          const init = { deltaX, deltaY, wheelDeltaX: -3 * deltaX, wheelDeltaY: -3 * deltaY, view, bubbles: true, cancelable: true };
          if (view.document.body?.dispatchEvent(new view.WheelEvent('wheel', init))) kept++;
          await new Promise(resolve => setTimeout(resolve, 16));
        }
        return kept;
      },
      [dx, dy, count] as const,
    );

  test('pages: one swipe is one page, also into the next chapter', async ({ page }) => {
    await open(page);
    await page.mouse.move(400, 400);
    await stream(page, 15, 2, 20);
    await expect.poll(() => left(page)).toBe(1);
    await page.keyboard.press('End');
    await page.waitForTimeout(200);
    await stream(page, 15, 0, 40);
    await chapterShown(page, 'Глава 2');
    await page.waitForTimeout(300);
    expect(await left(page)).toBe(0);
  });

  test('scroll: the end of the chapter stops the wheel, and a new gesture there goes on', async ({ page }) => {
    await open(page, { flow: 'scroll' });
    await page.mouse.move(400, 400);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(600);
    await chapterShown(page, 'Глава 1');
    const end = await top(page);
    expect(end).toBeGreaterThan(1000);
    // The browser may scroll only until the chapter changes. The inertia does not move the new one.
    expect(await stream(page, 0, 40, 30)).toBeLessThan(5);
    await chapterShown(page, 'Глава 2');
    expect((await progress(page)).fraction).toBeGreaterThan(0.4);
    await page.waitForTimeout(600);
    await stream(page, 0, -40, 30);
    await chapterShown(page, 'Глава 1');
    await expect.poll(() => top(page)).toBe(end);
    // A wheel with notches does the same.
    await page.waitForTimeout(600);
    await page.mouse.wheel(0, 100);
    await chapterShown(page, 'Глава 2');
  });

  test('scroll: a swipe to the side changes the chapter', async ({ page }) => {
    await open(page, { flow: 'scroll' });
    await page.mouse.move(400, 400);
    await stream(page, 20, 0, 12);
    await chapterShown(page, 'Глава 2');
    await page.waitForTimeout(300);
    await stream(page, -20, 0, 12);
    await chapterShown(page, 'Глава 1');
  });
});
