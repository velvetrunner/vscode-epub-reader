import type { Strings } from '../../shared/protocol';
import type { Section } from '../../vendor/foliate-js/epub';
import type { Book } from '../book';
import { addControls, CONTROLS_CSS } from './controls';
import { load, replaceWith, sourcesOf, titleOf, webAddress, type Fetch } from './source';
import { keyOf, Track, type Recording } from './track';

/** The element that stands in the book in the place of <audio>. */
export const PLAYER = 'reader-player';

const HOST_CSS = `:host { display: block; container-type: inline-size; box-sizing: border-box; width: 100%; margin: 0.4em 0; break-inside: avoid; }
:host([hidden]) { display: none; }`;

const FILM_CSS = `:host { display: block; text-align: center; break-inside: avoid; }
:host([hidden]) { display: none; }
button { padding: 1.5em; border: 1px solid; border-radius: 8px; color: inherit; background: none; font: 0.8em/1.3 system-ui, sans-serif; cursor: pointer; }`;

/** The recording that was open when the page was closed. VS Code closes the page each time its tab is hidden. */
export interface OpenRecording extends Recording {
  readonly time: number;
  readonly rate: number;
}

/** Plays the recordings of the book. The latest one has controls also over the page, while its own place is not visible. */
export class Players {
  readonly element = document.createElement('div');
  readonly #tracks = new Map<string, Track>();
  /** The players in the chapter that is shown. */
  readonly #shown = new Map<HTMLElement, Track>();
  #current: Track | undefined;
  #disconnect: (() => void) | undefined;
  #saved = 0;

  constructor(
    private readonly book: Book,
    private readonly strings: Strings,
    private readonly events: {
      fetch: Fetch;
      openExternal(url: string): void;
      /** Shows the place of a recording in the book. */
      show(section: string, find: (doc: Document) => Element | null): void;
      /** The person closed the controls that had the focus. */
      closed(): void;
      save(recording: OpenRecording | undefined): void;
    },
  ) {
    this.element.className = 'player';
    this.element.hidden = true;
    const style = document.createElement('style');
    style.textContent = CONTROLS_CSS;
    document.head.append(style);
  }

  /** Gives a chapter or a note working players. Returns a function to call when it is no longer shown. */
  adopt(doc: Document, section: Section): () => void {
    const ends: (() => void)[] = [];
    for (const audio of [...doc.querySelectorAll('audio')]) {
      const recording = { section: section.id, title: titleOf(audio), sources: sourcesOf(audio, this.book, section) };
      if (!recording.sources.length) continue;
      const track = this.#track(recording);
      track.audio.loop = audio.hasAttribute('loop');
      const host = replaceWith(audio, PLAYER);
      const root = host.attachShadow({ mode: 'open' });
      const style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
      style.textContent = HOST_CSS + CONTROLS_CSS;
      root.append(style);
      const disconnect = addControls(root, track, this.strings, this.events.openExternal);
      this.#shown.set(host, track);
      ends.push(() => {
        disconnect();
        this.#shown.delete(host);
      });
    }
    for (const video of [...doc.querySelectorAll('video')]) ends.push(this.#adoptVideo(video, section));
    void this.#prepare([...this.#shown.values()]);
    return () => {
      for (const end of ends) end();
      const used = new Set([this.#current, ...this.#shown.values()]);
      for (const [key, track] of this.#tracks) {
        if (used.has(track)) continue;
        track.dispose();
        this.#tracks.delete(key);
      }
      this.update();
    };
  }

  /** One after another, to show how long they are. */
  async #prepare(tracks: Track[]): Promise<void> {
    for (const track of tracks) if (!track.address && this.#tracks.has(track.key)) await track.prepare();
  }

  #track(recording: Recording): Track {
    const key = keyOf(recording);
    const known = this.#tracks.get(key);
    if (known) return known;
    const track = new Track(recording, this.book, this.events.fetch);
    this.#tracks.set(key, track);
    track.addEventListener('change', () => this.#changed(track));
    return track;
  }

  #changed(track: Track): void {
    if (track.started && track !== this.#current && (track.isPlaying || track.busy)) this.#open(track);
    if (track !== this.#current) return;
    // The time changes four times a second.
    if (track.isPlaying && performance.now() - this.#saved < 2000) return;
    this.#save();
    this.update();
  }

  #save(): void {
    const track = this.#current;
    this.#saved = performance.now();
    this.events.save(track && { ...track.recording, time: track.audio.currentTime, rate: track.audio.playbackRate });
  }

  /** Only one recording plays at a time. */
  #open(track: Track): void {
    this.#current?.audio.pause();
    this.#disconnect?.();
    this.#current = track;
    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'title';
    title.title = this.strings.showInBook;
    title.textContent = track.recording.title || this.strings.recording;
    title.addEventListener('click', () => this.events.show(track.recording.section, doc => this.#hostOf(track, doc)));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close-player';
    close.setAttribute('aria-label', this.strings.close);
    close.textContent = '×';
    close.addEventListener('click', () => this.#close());
    this.element.replaceChildren(title);
    this.#disconnect = addControls(this.element, track, this.strings, this.events.openExternal);
    this.element.append(close);
    this.update();
  }

  #close(): void {
    const track = this.#current;
    if (!track) return;
    this.#disconnect?.();
    this.#current = undefined;
    track.audio.pause();
    track.started = false;
    this.#save();
    this.update();
    if (![...this.#shown.values()].includes(track)) {
      track.dispose();
      this.#tracks.delete(track.key);
    }
    this.events.closed();
  }

  #hostOf(track: Track, doc?: Document): HTMLElement | null {
    for (const [host, other] of this.#shown) if (other === track && host.isConnected && (!doc || host.ownerDocument === doc)) return host;
    return null;
  }

  /** Shows the controls over the page while those in the book cannot be seen. */
  update(): void {
    const track = this.#current;
    const hide = !track || this.#isVisible(this.#hostOf(track));
    if (this.element.hidden === hide) return;
    const focused = this.element.contains(document.activeElement);
    this.element.hidden = hide;
    if (hide && focused && track) this.events.closed();
  }

  #isVisible(host: HTMLElement | null): boolean {
    const view = host?.ownerDocument.defaultView;
    if (!host || !view) return false;
    const { left, right, top, bottom, width } = host.getBoundingClientRect();
    return width > 0 && right > 1 && left < view.innerWidth - 1 && bottom > 1 && top < view.innerHeight - 1;
  }

  /** Plays or pauses the latest recording, or else the first one on the page, or in the chapter. */
  toggle(): void {
    const hosts = [...this.#shown.keys()];
    const track = this.#current ?? this.#shown.get(hosts.find(host => this.#isVisible(host)) ?? hosts[0]!);
    void track?.toggle();
  }

  /** Opens what was open before, paused at the same time. */
  async restore({ time, rate, ...recording }: OpenRecording): Promise<void> {
    const track = this.#track(recording);
    track.started = true;
    track.audio.defaultPlaybackRate = track.audio.playbackRate = rate;
    this.#open(track);
    // Without a click nothing is loaded from the web.
    if (!track.address && (await track.prepare())) track.seek(time);
    else if (track.address) track.audio.addEventListener('loadedmetadata', () => track.seek(time), { once: true });
  }

  /** A film stays in the chapter, with the controls of the browser. One from the web waits for a click. */
  #adoptVideo(video: HTMLVideoElement, section: Section): () => void {
    const sources = sourcesOf(video, this.book, section);
    if (!sources.length) return () => undefined;
    let free: (() => void) | null = null;
    let ended = false;
    const start = async () => {
      video.controls = true;
      const loaded = await load(video, sources, this.book, this.events.fetch);
      if (ended) loaded?.();
      else free = loaded;
      return !!loaded;
    };
    video.addEventListener('play', () => this.#current?.audio.pause());
    const address = webAddress(sources);
    if (!address) void start();
    else {
      const host = replaceWith(video, 'reader-film');
      const button = video.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
      const site = URL.canParse(address) ? new URL(address).hostname.replace(/^www\./, '') : address;
      button.type = 'button';
      button.textContent = this.strings.playFrom.replace('{0}', site);
      const root = host.attachShadow({ mode: 'open' });
      const style = video.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'style');
      style.textContent = FILM_CSS;
      root.append(style, button);
      button.addEventListener('click', async () => {
        host.replaceWith(video);
        if (await start()) return void video.play().catch(() => undefined);
        video.replaceWith(host);
        button.textContent = `${this.strings.unplayable} ${this.strings.openInBrowser}`;
        button.addEventListener('click', event => {
          event.stopImmediatePropagation();
          this.events.openExternal(address);
        }, { capture: true });
      });
    }
    return () => {
      ended = true;
      free?.();
    };
  }
}
