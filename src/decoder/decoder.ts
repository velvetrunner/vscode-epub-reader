import { createAacDecoder } from '@ts-audio/aac';
import { createOpusDecoder } from '@ts-audio/opus';
import { ADTS, BlobSource, EncodedPacketSink, Input, MP4, OGG, QTFF, type EncodedPacket, type InputAudioTrack } from 'mediabunny';
import { FLAC_MP4, flacFragment, flacHeader, type Pcm } from './flac';

/**
 * VS Code for the desktop comes without the decoders for AAC and Opus, so an ordinary .m4a stays silent there. This part
 * of the reader decodes such sound itself. It is a separate file, loaded only for a recording that needs it.
 */

/** How many seconds to keep ready, and to keep after they were heard. The browser gives about 12 MB for the whole. */
const AHEAD = 20;
const BEHIND = 10;
/** Seconds of sound in one part. */
const PART = 1;

type Codec = 'aac' | 'opus';

async function soundTrack(blob: Blob): Promise<InputAudioTrack | null> {
  const input = new Input({ formats: [MP4, QTFF, ADTS, OGG], source: new BlobSource(blob) });
  const track = await input.getPrimaryAudioTrack().catch(() => null);
  return track && (track.codec === 'aac' || track.codec === 'opus') ? track : null;
}

/** Sampling rates by their number in the description of AAC. */
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** Reads packets one after another and gives their sound, with the time of its first sample. */
class Reader {
  readonly #sink: EncodedPacketSink;
  #decoder: ReturnType<typeof createAacDecoder> | undefined;
  #next: EncodedPacket | null = null;
  /** Sound before this time only prepares the decoder. */
  #from = 0;

  constructor(private readonly track: InputAudioTrack) {
    this.#sink = new EncodedPacketSink(track);
  }

  async seek(time: number): Promise<void> {
    const config = await this.track.getDecoderConfig();
    if (!config) throw new Error('unknown sound');
    const { sampleRate, numberOfChannels: channels, description } = config;
    // Each packet of AAC adds to the one before it, and Opus needs 80 ms to settle.
    const early = Math.max(0, time - 0.1);
    this.#next = (early > 0 ? await this.#sink.getPacket(early) : null) ?? (await this.#sink.getFirstPacket());
    this.#from = time;
    const codec = this.track.codec as Codec;
    const bytes = description
      ? new Uint8Array(ArrayBuffer.isView(description) ? description.buffer.slice(description.byteOffset, description.byteOffset + description.byteLength) as ArrayBuffer : description as ArrayBuffer)
      : codec === 'aac'
        ? Uint8Array.of(0x10 | (RATES.indexOf(sampleRate) >> 1), ((RATES.indexOf(sampleRate) & 1) << 7) | (channels << 3))
        : undefined;
    const create = codec === 'aac' ? createAacDecoder : createOpusDecoder;
    this.#decoder?.close?.();
    this.#decoder = create({ type: 'audio', id: 1, index: 0, codec, sampleRate, channels, ...(bytes && { codecDescription: bytes }) });
  }

  /** About a second of sound, or null at the end. */
  async read(): Promise<{ time: number; pcm: Pcm } | null> {
    const parts: Float32Array[][] = [];
    let time = 0;
    let sampleRate = 0;
    let length = 0;
    while (this.#next && (!sampleRate || length < PART * sampleRate)) {
      const packet = this.#next;
      this.#next = await this.#sink.getNextPacket(packet);
      const chunk = this.#decoder!.decode({ data: packet.data, timestamp: packet.timestamp, duration: packet.duration, isKeyframe: true, trackId: 1 });
      const count = chunk?.channels[0]?.length ?? 0;
      if (!chunk || !count) continue;
      const skip = Math.max(0, Math.round((this.#from - packet.timestamp) * chunk.sampleRate));
      if (skip >= count) continue;
      if (!parts.length) time = packet.timestamp + skip / chunk.sampleRate;
      sampleRate = chunk.sampleRate;
      const channels = stereo(chunk.channels);
      parts.push(skip ? channels.map(channel => channel.subarray(skip)) : channels);
      length += count - skip;
    }
    if (!parts.length) return null;
    const channels = parts[0]!.map((_, index) => {
      const whole = new Float32Array(length);
      let at = 0;
      for (const part of parts) {
        const channel = part[index] ?? part[0]!;
        whole.set(channel, at);
        at += channel.length;
      }
      return whole;
    });
    return { time, pcm: { sampleRate, channels } };
  }
}

/** More than two channels become one. */
function stereo(channels: Float32Array[]): Float32Array[] {
  if (channels.length <= 2) return channels;
  return [channels[0]!.map((_, i) => channels.reduce((sum, channel) => sum + (channel[i] ?? 0), 0) / channels.length)];
}

const once = (target: EventTarget, ...types: string[]) =>
  new Promise<void>(resolve => {
    const done = () => {
      for (const type of types) target.removeEventListener(type, done);
      resolve();
    };
    for (const type of types) target.addEventListener(type, done);
  });

/** Makes the element play the sound of the file. Returns a function that ends it, or null when there is no such sound. */
export async function attach(element: HTMLMediaElement, blob: Blob): Promise<(() => void) | null> {
  const track = await soundTrack(blob);
  if (!track) return null;
  const duration = await track.computeDuration();
  const reader = new Reader(track);
  await reader.seek(0);
  // A damaged or unusual file fails here, before the element changes.
  let part = await reader.read();
  if (!part) return null;

  const { sampleRate, channels } = part.pcm;
  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  const opened = once(source, 'sourceopen');
  element.src = url;
  await opened;
  URL.revokeObjectURL(url);
  const buffer = source.addSourceBuffer(FLAC_MP4);
  const change = async (action: () => void) => {
    const done = once(buffer, 'updateend');
    action();
    await done;
  };
  await change(() => buffer.appendBuffer(flacHeader(sampleRate, channels.length)));
  source.duration = duration;

  const controller = new AbortController();
  const { signal } = controller;
  let moved = false;
  let wake = () => {};
  const listen = (type: string, action: () => void) => element.addEventListener(type, action, { signal });
  listen('seeking', () => {
    const { buffered, currentTime } = element;
    const ready = buffered.length > 0 && currentTime >= buffered.start(0) && currentTime < buffered.end(0);
    moved = !ready;
    wake();
  });
  listen('timeupdate', () => wake());
  // Another file in the same element.
  listen('emptied', () => controller.abort());
  signal.addEventListener('abort', () => wake());

  const fill = async () => {
    /** The number of the next sample. Counting them leaves no gaps from rounding. */
    let sample = -1;
    while (!signal.aborted) {
      if (moved) {
        moved = false;
        await reader.seek(element.currentTime);
        await change(() => buffer.remove(0, Infinity));
        sample = -1;
        part = await reader.read();
        continue;
      }
      const { buffered, currentTime } = element;
      const end = buffered.length ? buffered.end(buffered.length - 1) : 0;
      if (!part || (sample >= 0 && end - currentTime > AHEAD)) {
        if (!part && source.readyState === 'open') source.endOfStream();
        await new Promise<void>(resolve => (wake = resolve));
        continue;
      }
      const start = Math.round(part.time * sampleRate);
      if (sample < 0 || Math.abs(start - sample) > sampleRate / 20) sample = Math.max(0, start);
      const fragment = flacFragment(part.pcm, sample);
      sample += part.pcm.channels[0]!.length;
      await change(() => buffer.appendBuffer(fragment));
      if (signal.aborted) return;
      if (buffered.length && element.currentTime - buffered.start(0) > 2 * BEHIND) await change(() => buffer.remove(0, element.currentTime - BEHIND));
      part = await reader.read();
    }
  };
  // Aborting closes the source, and then the last change fails.
  fill().catch(error => signal.aborted || console.error(error));
  return () => controller.abort();
}

/**
 * Plays the sound of a film beside it. VS Code can show the picture of an ordinary .mp4, but not decode its sound.
 * Returns null when the film has no such sound.
 */
export async function accompany(film: HTMLVideoElement, blob: Blob): Promise<(() => void) | null> {
  const sound = new Audio();
  const end = await attach(sound, blob);
  if (!end) return null;
  const controller = new AbortController();
  const listen = (types: string[], action: () => void) => {
    for (const type of types) film.addEventListener(type, action, { signal: controller.signal });
  };
  const follow = () => {
    sound.volume = film.volume;
    sound.muted = film.muted;
    sound.playbackRate = film.playbackRate;
    if (Math.abs(sound.currentTime - film.currentTime) > 0.15) sound.currentTime = film.currentTime;
  };
  listen(['playing'], () => {
    follow();
    void sound.play().catch(() => undefined);
  });
  listen(['pause', 'waiting', 'ended'], () => sound.pause());
  listen(['seeking', 'volumechange', 'ratechange', 'timeupdate'], follow);
  return () => {
    controller.abort();
    sound.pause();
    end();
  };
}
