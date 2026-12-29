/**
 * Writes sound as FLAC in fragments of MP4, the form in which every build of Chromium takes sound in parts. The samples
 * are stored as they are, without compression, because the result lives only in the memory.
 */
export interface Pcm {
  readonly sampleRate: number;
  /** One array for each channel, one or two. */
  readonly channels: Float32Array[];
}

export const FLAC_MP4 = 'audio/mp4; codecs="flac"';
const BLOCK = 4096;

const table = (bits: 8 | 16, polynomial: number) =>
  Uint16Array.from({ length: 256 }, (_, byte) => {
    let value = byte << (bits - 8);
    for (let i = 0; i < 8; i++) value = value & (1 << (bits - 1)) ? (value << 1) ^ polynomial : value << 1;
    return value;
  });
const CRC8 = table(8, 0x07);
const CRC16 = table(16, 0x8005);

const crc8 = (bytes: Uint8Array) => bytes.reduce((crc, byte) => CRC8[(crc ^ byte) & 0xff]! & 0xff, 0);
const crc16 = (bytes: Uint8Array) => bytes.reduce((crc, byte) => ((crc << 8) ^ CRC16[((crc >> 8) ^ byte) & 0xff]!) & 0xffff, 0);

/** The number of the first sample, in the extended UTF-8 of FLAC. */
function coded(value: number): number[] {
  if (value < 0x80) return [value];
  const tail: number[] = [];
  let limit = 0x40;
  while (value >= limit) {
    tail.unshift(0x80 | value % 64);
    value = Math.floor(value / 64);
    limit = tail.length === 1 ? 0x20 : limit / 2;
  }
  return [((0xff << (7 - tail.length)) & 0xff) | value, ...tail];
}

function flacFrame({ channels }: Pcm, from: number, length: number, first: number): Uint8Array<ArrayBuffer> {
  const head = [0xff, 0xf9, 0x70, ((channels.length - 1) << 4) | 0x08, ...coded(first), (length - 1) >> 8, (length - 1) & 0xff];
  const frame = new Uint8Array(head.length + 1 + channels.length * (1 + 2 * length) + 2);
  frame.set(head);
  frame[head.length] = crc8(frame.subarray(0, head.length));
  const view = new DataView(frame.buffer);
  let at = head.length + 1;
  for (const channel of channels) {
    // A subframe with plain samples.
    frame[at++] = 0x02;
    for (let i = 0; i < length; i++, at += 2) view.setInt16(at, Math.max(-32768, Math.min(32767, Math.round((channel[from + i] ?? 0) * 32767))));
  }
  view.setUint16(at, crc16(frame.subarray(0, at)));
  return frame;
}

type Part = Uint8Array | number[];
const u16 = (value: number) => [(value >> 8) & 0xff, value & 0xff];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)];
const u64 = (value: number) => [...u32(Math.floor(value / 2 ** 32)), ...u32(value % 2 ** 32)];
const zeros = (count: number) => new Array<number>(count).fill(0);
const text = (value: string) => [...value].map(letter => letter.charCodeAt(0));

function join(parts: Part[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}

function box(name: string, ...parts: Part[]): Uint8Array<ArrayBuffer> {
  const body = join(parts);
  return join([u32(body.length + 8), text(name), body]);
}

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

/** What comes before all fragments. */
export function flacHeader(sampleRate: number, channels: number): Uint8Array<ArrayBuffer> {
  const streamInfo = [...u16(16), ...u16(BLOCK), ...zeros(6), ...u32(((sampleRate << 12) | ((channels - 1) << 9) | (15 << 4)) >>> 0), ...zeros(4), ...zeros(16)];
  const dfLa = box('dfLa', u32(0), [0x80, 0, 0, streamInfo.length], streamInfo);
  // The box has 16 bits for the rate. A higher one is read from dfLa.
  const entry = box('fLaC', zeros(6), u16(1), zeros(8), u16(channels), u16(16), zeros(4), u16(sampleRate > 0xffff ? 0 : sampleRate), u16(0), dfLa);
  const empty = (name: string, extra = 4) => box(name, u32(0), zeros(extra));
  const stbl = box('stbl', box('stsd', u32(0), u32(1), entry), empty('stts'), empty('stsc'), empty('stsz', 8), empty('stco'));
  const minf = box('minf', box('smhd', zeros(8)), box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))), stbl);
  const mdia = box('mdia', box('mdhd', zeros(12), u32(sampleRate), u32(0), u16(0x55c4), u16(0)), box('hdlr', zeros(8), text('soun'), zeros(13)), minf);
  const tkhd = box('tkhd', u32(3), zeros(8), u32(1), zeros(20), u16(0x0100), u16(0), MATRIX, zeros(8));
  const mvhd = box('mvhd', zeros(12), u32(sampleRate), u32(0), u32(0x10000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2));
  const mvex = box('mvex', box('trex', u32(0), u32(1), u32(1), zeros(12)));
  return join([box('ftyp', text('iso5'), u32(0), text('iso5mp41')), box('moov', mvhd, box('trak', tkhd, mdia), mvex)]);
}

/** One fragment. `first` is the number of its first sample since the start of the recording. */
export function flacFragment(pcm: Pcm, first: number): Uint8Array<ArrayBuffer> {
  const total = pcm.channels[0]?.length ?? 0;
  const frames: Uint8Array[] = [];
  const lengths: number[] = [];
  for (let at = 0; at < total; at += BLOCK) {
    const length = Math.min(BLOCK, total - at);
    frames.push(flacFrame(pcm, at, length, first + at));
    lengths.push(length);
  }
  const moof = (offset: number) =>
    box(
      'moof',
      box('mfhd', u32(0), u32(1)),
      box(
        'traf',
        // The offset below counts from the start of this box.
        box('tfhd', u32(0x020000), u32(1)),
        box('tfdt', u32(0x01000000), u64(first)),
        // For each frame: how many samples of sound, and how many bytes.
        box('trun', u32(0x000301), u32(frames.length), u32(offset), frames.flatMap((frame, i) => [...u32(lengths[i]!), ...u32(frame.length)])),
      ),
    );
  return join([moof(moof(0).length + 8), box('mdat', ...frames)]);
}
