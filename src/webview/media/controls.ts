import type { Strings } from '../../shared/protocol';
import type { Track } from './track';

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
const PLAY = 'M5 3.2v9.6a.6.6 0 0 0 .9.5l7.8-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5z';
const PAUSE = 'M4 3h2.8v10H4zM9.2 3H12v10H9.2z';
const RATES = [1, 1.25, 1.5, 0.5, 0.75];
/** Seconds for one press of an arrow key. */
const STEP = 5;

/** The controls take the color and the size of the text around them, so they fit every book and palette. */
export const CONTROLS_CSS = `
.controls { display: flex; align-items: center; gap: 0.6em; min-width: 0; font: 0.8em/1.3 var(--reader-ui, system-ui, sans-serif); font-variant-numeric: tabular-nums; letter-spacing: normal; text-align: start; text-indent: 0; }
.controls * { box-sizing: border-box; }
.controls .time span { opacity: 0.75; }
.controls button { flex: none; margin: 0; padding: 0; border: 0; border-radius: 99px; color: inherit; background: none; font: inherit; cursor: pointer; }
.controls .play { display: grid; place-items: center; width: 2.4em; height: 2.4em; background: color-mix(in srgb, currentColor 12%, transparent); }
.controls .play:hover, .controls .rate:hover { background: color-mix(in srgb, currentColor 20%, transparent); }
.controls .rate { min-width: 3.4em; padding: 0.3em 0.4em; }
.controls svg { width: 1.2em; height: 1.2em; fill: currentColor; }
.controls[aria-busy=true] svg { opacity: 0.4; }
.controls .time { flex: none; }
.controls input { flex: 1; width: 0; min-width: 2em; color: inherit; height: 1.6em; margin: 0; appearance: none; background: none; cursor: pointer; }
.controls input:disabled { opacity: 0.5; cursor: default; }
.controls input::-webkit-slider-runnable-track { height: 0.25em; border-radius: 99px; background: linear-gradient(to right, currentColor var(--played, 0%), color-mix(in srgb, currentColor 28%, transparent) var(--played, 0%)); }
.controls input::-webkit-slider-thumb { appearance: none; width: 0.9em; height: 0.9em; margin-top: -0.325em; border-radius: 50%; background: currentColor; }
.controls input::-moz-range-track { height: 0.25em; border-radius: 99px; background: linear-gradient(to right, currentColor var(--played, 0%), color-mix(in srgb, currentColor 28%, transparent) var(--played, 0%)); }
.controls input::-moz-range-thumb { width: 0.9em; height: 0.9em; border: 0; border-radius: 50%; background: currentColor; }
.controls :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.controls .problem { flex: 1; min-width: 0; }
.controls .problem button { text-decoration: underline; border-radius: 0; }
.controls [hidden] { display: none; }
@container (max-width: 17em) { .controls .rate { display: none; } }
@container (max-width: 13em) { .controls .time span { display: none; } }
@media (pointer: coarse) { .controls .play { width: 44px; height: 44px; } .controls input, .controls .rate { min-height: 40px; } }
@media (forced-colors: active) { .controls button { border: 1px solid; } .controls input { appearance: auto; } }
`;

export function clock(seconds: number, whole = seconds): string {
  const total = Math.floor(seconds);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const two = (value: number) => String(value).padStart(2, '0');
  return whole >= 3600 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Buttons and a slider for a track, in the book or over it. Returns a function that disconnects them. */
export function addControls(parent: Node, track: Track, strings: Strings, openExternal: (url: string) => void): () => void {
  const doc = parent.ownerDocument!;
  const create = <K extends keyof HTMLElementTagNameMap>(name: K, className = '') => {
    const element = doc.createElementNS(XHTML, name) as HTMLElementTagNameMap[K];
    if (className) element.className = className;
    return element;
  };
  const button = (className: string, action: () => void) => {
    const element = create('button', className);
    element.type = 'button';
    element.addEventListener('click', action);
    return element;
  };
  const row = create('div', 'controls');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', track.recording.title || strings.recording);

  const play = button('play', () => void track.toggle());
  const icon = doc.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const shape = icon.appendChild(doc.createElementNS(SVG, 'path'));
  play.append(icon);

  const time = create('span', 'time');
  const now = time.appendChild(doc.createTextNode(''));
  const whole = time.appendChild(create('span'));
  const slider = create('input');
  slider.type = 'range';
  slider.min = '0';
  slider.step = 'any';
  slider.setAttribute('aria-label', strings.place);
  slider.addEventListener('input', () => track.seek(Number(slider.value)));
  slider.addEventListener('keydown', event => {
    const { currentTime } = track.audio;
    const to = {
      ArrowLeft: currentTime - STEP, ArrowDown: currentTime - STEP, ArrowRight: currentTime + STEP, ArrowUp: currentTime + STEP,
      PageDown: currentTime - 60, PageUp: currentTime + 60, Home: 0, End: track.duration,
    }[event.key];
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    track.seek(to);
  });
  const rate = button('rate', () => {
    const next = RATES[(RATES.indexOf(track.audio.playbackRate) + 1) % RATES.length]!;
    // Loading a recording sets the speed back to the default one.
    track.audio.defaultPlaybackRate = track.audio.playbackRate = next;
  });
  const problem = create('span', 'problem');
  problem.setAttribute('role', 'status');
  row.append(play, time, slider, rate, problem);
  parent.appendChild(row);

  const set = (element: Element, name: string, value: string) => {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  };
  const update = () => {
    const { audio, duration, isPlaying, busy, failed, site } = track;
    set(shape, 'd', isPlaying ? PAUSE : PLAY);
    set(play, 'aria-label', isPlaying ? strings.pause : strings.play);
    set(row, 'aria-busy', String(busy));
    const text = duration ? clock(audio.currentTime, duration) : (site ?? '');
    if (now.data !== text) now.data = text;
    const length = duration ? ` / ${clock(duration)}` : '';
    if (whole.textContent !== length) whole.textContent = length;
    slider.disabled = !duration;
    slider.max = String(duration || 1);
    slider.value = String(audio.currentTime);
    slider.style.setProperty('--played', `${duration ? (100 * audio.currentTime) / duration : 0}%`);
    set(slider, 'aria-valuetext', strings.placeOf.replace('{0}', clock(audio.currentTime, duration)).replace('{1}', clock(duration)));
    const speed = `${audio.playbackRate}×`;
    if (rate.textContent !== speed) {
      rate.textContent = speed;
      rate.setAttribute('aria-label', strings.speed.replace('{0}', String(audio.playbackRate)));
    }
    time.hidden = slider.hidden = rate.hidden = failed;
    problem.hidden = !failed;
    if (failed && !problem.textContent) {
      problem.textContent = `${strings.unplayable} `;
      const { address } = track;
      if (address) {
        const link = button('', () => openExternal(address));
        link.textContent = strings.openInBrowser;
        problem.append(link);
      }
    } else if (!failed) problem.textContent = '';
  };
  track.addEventListener('change', update);
  update();
  return () => track.removeEventListener('change', update);
}
