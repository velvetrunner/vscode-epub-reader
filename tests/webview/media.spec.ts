import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { customBook, xhtml, type Item } from '../fixtures/books';
import { chapterShown, openInPage, sent, tell } from './page';

const TYPES: Record<string, string> = { 'tone.m4a': 'audio/mp4', 'tone.aac': 'audio/aac', 'tone.opus': 'audio/ogg', 'tone.mp3': 'audio/mpeg', 'film.mp4': 'video/mp4' };
const media = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/media/${name}`));
const file = (name: string): Item => ({ path: `audio/${name}`, type: TYPES[name]!, data: media(name), resource: true });
const text = Array.from({ length: 60 }, (_, i) => `<p>${i}. ${'Железният път към Витоша. '.repeat(12)}</p>`).join('');

const recorded = (audio: string, files: string[] = [], after = '') =>
  customBook({
    items: [
      { path: 'c1.xhtml', data: xhtml('1', `<h1>Глава 1</h1><figure><figcaption>Рецитация</figcaption>${audio}</figure>${after}${text}`) },
      { path: 'c2.xhtml', data: xhtml('2', `<h1>Глава 2</h1>${text}`) },
      ...files.map(file),
    ],
  });
const embedded = (name: string) => recorded(`<audio controls="controls" src="audio/${name}"><p>Няма звук.</p></audio>`, [name]);

const player = (page: Page) => page.frameLocator('iframe.book').locator('reader-player');
const overPage = (page: Page) => page.locator('.player');

/**
 * Keeps the sounds of the page, to look at them. The browser of the tests knows AAC and Opus, but VS Code for the desktop
 * does not, so here the browser gets such files damaged. The reader's decoder still gets the good ones.
 */
async function spy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const sounds: HTMLAudioElement[] = [];
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = file => createObjectURL(file instanceof Blob && /^audio\/(mp4|aac|ogg)/.test(file.type) ? new Blob(['damaged'], { type: file.type }) : file);
    HTMLMediaElement.prototype.canPlayType = () => '';
    Object.assign(window, {
      sounds,
      Audio: class extends Audio {
        constructor() {
          super();
          sounds.push(this);
        }
      },
    });
  });
}
const sounds = (page: Page) =>
  page.evaluate(() => (window as unknown as { sounds: HTMLAudioElement[] }).sounds.filter(sound => sound.src).map(({ currentTime, paused, duration, playbackRate }) => ({ currentTime, paused, duration, playbackRate })));

/** The loudest frequency of the sound that plays. */
const pitch = (page: Page) =>
  page.evaluate(async () => {
    const sound = (window as unknown as { sounds: HTMLAudioElement[] }).sounds.find(({ paused }) => !paused)!;
    const context = new AudioContext();
    const analyser = new AnalyserNode(context, { fftSize: 4096 });
    context.createMediaElementSource(sound).connect(analyser);
    await context.resume();
    await new Promise(resolve => setTimeout(resolve, 600));
    const levels = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(levels);
    const loudest = levels.indexOf(Math.max(...levels));
    return { frequency: (loudest * context.sampleRate) / 4096, level: levels[loudest]! };
  });

test.beforeEach(({ page }) => spy(page));

for (const [name, seconds] of [['tone.m4a', 60], ['tone.aac', 4], ['tone.opus', 4], ['tone.mp3', 4]] as const) {
  test(`plays ${name} from the book`, async ({ page }) => {
    await openInPage(page, embedded(name));
    await expect(player(page).locator('.time')).toHaveText(seconds === 60 ? '0:00 / 1:00' : /^0:00 \/ 0:0[34]$/);
    await player(page).getByRole('button', { name: 'Play' }).click();
    await expect(player(page).getByRole('button', { name: 'Pause' })).toBeVisible();
    const { frequency, level } = await pitch(page);
    expect(Math.abs(frequency - 440)).toBeLessThan(15);
    expect(level).toBeGreaterThan(-60);
    await expect.poll(async () => (await sounds(page))[0]!.currentTime).toBeGreaterThan(0.3);
  });
}

test('goes to any place of a decoded recording, and to its end', async ({ page }) => {
  await openInPage(page, embedded('tone.m4a'));
  const slider = player(page).getByRole('slider');
  await expect(slider).toBeEnabled();
  await player(page).getByRole('button', { name: 'Play' }).click();
  const time = async () => (await sounds(page))[0]!.currentTime;
  for (const target of [50, 5, 30]) {
    await slider.fill(String(target));
    await expect.poll(time).toBeGreaterThan(target + 0.2);
    expect(await time()).toBeLessThan(target + 3);
  }
  expect(Math.abs((await pitch(page)).frequency - 440)).toBeLessThan(15);
  await slider.fill('59');
  await expect.poll(async () => (await sounds(page))[0]!.paused).toBe(true);
  expect(await time()).toBeGreaterThan(59.8);
  // And again from the start.
  await player(page).getByRole('button', { name: 'Play' }).click();
  await expect.poll(time).toBeLessThan(5);
  await expect.poll(time).toBeGreaterThan(0.2);
});

test('the sound goes on in the next chapter, with controls over the page', async ({ page }) => {
  await openInPage(page, embedded('tone.m4a'));
  await chapterShown(page, 'Глава 1');
  await expect(player(page).getByRole('slider')).toBeEnabled();
  await player(page).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await sounds(page))[0]!.currentTime).toBeGreaterThan(0);
  await expect(overPage(page)).toBeHidden();
  await page.locator('iframe.book').press('PageDown');
  await expect(overPage(page)).toBeVisible();
  await page.locator('iframe.book').press('End');
  await page.locator('iframe.book').press('PageDown');
  await chapterShown(page, 'Глава 2');
  await expect(overPage(page).getByRole('button', { name: 'Рецитация' })).toBeVisible();
  expect((await sounds(page))[0]!.paused).toBe(false);
  const before = (await sounds(page))[0]!.currentTime;
  await expect.poll(async () => (await sounds(page))[0]!.currentTime).toBeGreaterThan(before);

  // Its title leads back to the same player, which is still connected.
  await overPage(page).getByRole('button', { name: 'Рецитация' }).click();
  await chapterShown(page, 'Глава 1');
  await expect(overPage(page)).toBeHidden();
  await player(page).getByRole('button', { name: 'Pause' }).click();
  expect((await sounds(page)).map(({ paused }) => paused)).toEqual([true]);
});

test('closing the controls over the page stops the sound', async ({ page }) => {
  await openInPage(page, embedded('tone.m4a'));
  await expect(player(page).getByRole('slider')).toBeEnabled();
  await player(page).getByRole('button', { name: 'Play' }).click();
  await page.locator('iframe.book').press('PageDown');
  await overPage(page).getByRole('button', { name: 'Close' }).click();
  await expect(overPage(page)).toBeHidden();
  expect((await sounds(page)).every(({ paused }) => paused)).toBe(true);
});

test('keys: the arrows move the slider and turn no pages; the command plays and pauses', async ({ page }) => {
  await openInPage(page, embedded('tone.m4a'));
  const slider = player(page).getByRole('slider');
  await expect(slider).toBeEnabled();
  await slider.press('ArrowRight');
  await expect(player(page).locator('.time')).toHaveText('0:05 / 1:00');
  await expect(player(page)).toBeInViewport();
  await player(page).getByRole('button', { name: 'Speed 1' }).click();
  await expect(player(page).getByRole('button', { name: 'Speed 1.25' })).toBeVisible();
  await tell(page, { type: 'playPause' });
  await expect.poll(async () => (await sounds(page))[0]).toMatchObject({ paused: false, playbackRate: 1.25 });
  await tell(page, { type: 'playPause' });
  await expect.poll(async () => (await sounds(page))[0]!.paused).toBe(true);
});

test('returns to the recording after the tab was hidden', async ({ page }) => {
  const recording = { section: 'c1.xhtml', title: 'Рецитация', sources: [{ href: 'audio/tone.m4a', type: 'audio/mp4' }], time: 42, rate: 0.75 };
  await openInPage(page, embedded('tone.m4a'), { state: JSON.stringify({ recording }) });
  await expect(player(page).locator('.time')).toHaveText('0:42 / 1:00');
  expect((await sounds(page))[0]).toMatchObject({ paused: true, playbackRate: 0.75 });
});

const REMOTE = 'https://example.org/chant.mp3';

test('a recording from the web is not touched before the person plays it', async ({ page }) => {
  const requests = await openInPage(page, recorded(`<audio controls="controls" autoplay="autoplay" preload="auto"><source src="${REMOTE}" type="audio/mpeg"/></audio>`));
  await page.route(REMOTE, route => {
    requests.push(REMOTE);
    return route.fulfill({ contentType: 'audio/mpeg', body: Buffer.from(media('tone.mp3')) });
  });
  await expect(player(page).locator('.time')).toHaveText('example.org');
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
  await player(page).getByRole('button', { name: 'Play' }).click();
  await expect(player(page).locator('.time')).toContainText('/ 0:04');
  await expect.poll(async () => (await sounds(page))[0]!.currentTime).toBeGreaterThan(0.2);
});

test('the extension reads a recording from the web that needs the decoder', async ({ page }) => {
  await openInPage(page, recorded('<audio controls="controls" src="https://example.org/chant.m4a"></audio>'));
  await player(page).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await sent(page)).at(-1)).toMatchObject({ type: 'fetchMedia', url: 'https://example.org/chant.m4a' });
  await page.evaluate(
    data => window.postMessage({ type: 'media', url: 'https://example.org/chant.m4a', data: Uint8Array.from(atob(data), c => c.charCodeAt(0)) }),
    Buffer.from(media('tone.m4a')).toString('base64'),
  );
  await expect.poll(async () => (await sounds(page))[0]?.currentTime ?? 0).toBeGreaterThan(0.2);
});

test('says when a recording cannot be played, and offers the browser', async ({ page }) => {
  await openInPage(page, recorded(`<audio controls="controls" src="${REMOTE}"></audio>`));
  await player(page).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await sent(page)).at(-1)).toMatchObject({ type: 'fetchMedia' });
  await tell(page, { type: 'media', url: REMOTE, data: null });
  await expect(player(page).getByRole('status')).toContainText('cannot be played');
  await player(page).getByRole('button', { name: 'Open in the browser' }).click();
  await expect.poll(async () => (await sent(page)).at(-1)).toEqual({ type: 'openExternal', url: REMOTE });
});

test('a film with AAC has its sound', async ({ page }) => {
  await openInPage(page, recorded('<video width="64" height="48" src="audio/film.mp4"></video>', ['film.mp4']));
  const film = page.frameLocator('iframe.book').locator('video');
  await expect.poll(() => film.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
  await expect.poll(async () => (await sounds(page)).length).toBe(1);
  await page.locator('iframe.book').click({ position: { x: 300, y: 300 } });
  await film.evaluate((video: HTMLVideoElement) => video.play());
  await expect.poll(async () => (await sounds(page))[0]!.currentTime).toBeGreaterThan(0.3);
  const gap = Math.abs((await film.evaluate((video: HTMLVideoElement) => video.currentTime)) - (await sounds(page))[0]!.currentTime);
  expect(gap).toBeLessThan(0.3);
  await film.evaluate((video: HTMLVideoElement) => video.pause());
  await expect.poll(async () => (await sounds(page))[0]!.paused).toBe(true);
});
