import type { Book } from '../book';
import { load, webAddress, type Fetch, type Source } from './source';

/** What is needed to find a recording again after the page was closed. */
export interface Recording {
  readonly section: string;
  readonly title: string;
  readonly sources: Source[];
}

/**
 * One recording. Its sound belongs to the page of the reader and not to the chapter, so it goes on when the person turns
 * to another chapter. Sends "change" whenever its controls have something new to show.
 */
export class Track extends EventTarget {
  readonly audio = new Audio();
  /** The site that it comes from, or null when it is in the book. */
  readonly site: string | null;
  readonly address: string | undefined;
  /** The person has played it. */
  started = false;
  busy = false;
  failed = false;
  #ready: Promise<boolean> | undefined;
  #free: (() => void) | undefined;
  #disposed = false;

  constructor(
    readonly recording: Recording,
    private readonly book: Book,
    private readonly fetch: Fetch,
  ) {
    super();
    this.address = webAddress(recording.sources);
    this.site = this.address && URL.canParse(this.address) ? new URL(this.address).hostname.replace(/^www\./, '') : null;
    for (const type of ['play', 'pause', 'timeupdate', 'seeking', 'durationchange', 'ratechange', 'ended']) this.audio.addEventListener(type, () => this.#changed());
  }

  get key(): string {
    return keyOf(this.recording);
  }

  get isPlaying(): boolean {
    return !this.audio.paused && !this.audio.ended;
  }

  get duration(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
  }

  /** Loads the recording. One from the web is loaded only when the person plays it. */
  prepare(): Promise<boolean> {
    return (this.#ready ??= this.#load());
  }

  async #load(): Promise<boolean> {
    this.busy = true;
    this.failed = false;
    this.#changed();
    const free = await load(this.audio, this.recording.sources, this.book, this.fetch);
    if (this.#disposed) {
      free?.();
      return false;
    }
    this.#free = free ?? undefined;
    this.busy = false;
    this.failed = !free;
    // Perhaps the network comes back, so the next click tries again.
    if (!free) this.#ready = undefined;
    this.#changed();
    return !!free;
  }

  async toggle(): Promise<void> {
    if (this.isPlaying) return this.audio.pause();
    this.started = true;
    this.#changed();
    if (await this.prepare()) await this.audio.play().catch(() => undefined);
  }

  seek(time: number): void {
    if (this.duration) this.audio.currentTime = Math.max(0, Math.min(this.duration, time));
  }

  dispose(): void {
    this.#disposed = true;
    this.#free?.();
    this.#free = undefined;
  }

  #changed(): void {
    this.dispatchEvent(new Event('change'));
  }
}

export const keyOf = ({ section, sources }: Recording) => JSON.stringify([section, ...sources.map(({ href }) => href)]);
