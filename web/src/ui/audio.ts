/** Decoding to mono samples, and a minimal seekable player on the Web Audio API. */

export interface DecodedAudio {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
  buffer: AudioBuffer;
}

/** Sample rate from a WAV file's fmt chunk, or null if the bytes are not a WAV file. */
export function wavSampleRate(bytes: ArrayBuffer): number | null {
  const v = new DataView(bytes);
  const tag = (o: number): string =>
    String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  for (let off = 12; off + 8 <= bytes.byteLength;) {
    const size = v.getUint32(off + 4, true);
    if (tag(off) === 'fmt ')
      return off + 16 <= bytes.byteLength ? v.getUint32(off + 12, true) : null;
    off += 8 + size + (size % 2); // chunks are padded to even length
  }
  return null;
}

const ascii = (v: DataView, o: number, n: number): string =>
  String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(o + i)));

/** Bytes taken by a leading ID3v2 tag (MP3 and some FLAC files start with one), else 0. */
function id3Length(v: DataView): number {
  if (v.byteLength < 10 || ascii(v, 0, 3) !== 'ID3') return 0;
  const size =
    ((v.getUint8(6) & 0x7f) << 21) |
    ((v.getUint8(7) & 0x7f) << 14) |
    ((v.getUint8(8) & 0x7f) << 7) |
    (v.getUint8(9) & 0x7f);
  const footer = v.getUint8(5) & 0x10 ? 10 : 0;
  return 10 + size + footer;
}

/** FLAC STREAMINFO: the 20-bit sample rate 10 bytes into the block body at `body`. */
function flacRate(v: DataView, body: number): number {
  return (
    (v.getUint8(body + 10) << 12) | (v.getUint8(body + 11) << 4) | (v.getUint8(body + 12) >> 4)
  );
}

const MP3_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};
const MP3_KBPS_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_KBPS_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** An MPEG audio frame header at `o`: its sample rate and (Layer III) frame length, or null. */
function mp3Frame(v: DataView, o: number): { rate: number; length: number } | null {
  if (o + 4 > v.byteLength) return null;
  const h = v.getUint32(o);
  if (h >>> 21 !== 0x7ff) return null;
  const version = (h >>> 19) & 3;
  const layer = (h >>> 17) & 3;
  const bitrate = (h >>> 12) & 15;
  const rate = MP3_RATES[version]?.[(h >>> 10) & 3];
  if (version === 1 || layer === 0 || bitrate === 15 || rate === undefined) return null;
  if (layer !== 1 || bitrate === 0) return { rate, length: 0 }; // not Layer III / free format: no length check
  const kbps = (version === 3 ? MP3_KBPS_V1_L3 : MP3_KBPS_V2_L3)[bitrate] ?? 0;
  const length = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / rate) + ((h >>> 9) & 1);
  return { rate, length };
}

/**
 * The sample rate a file was recorded at, read from its header: WAV, FLAC,
 * Ogg (Vorbis, Opus, FLAC), MP3, MP4/M4A (AAC) and WebM/Opus. Null for other
 * formats or damaged headers. Opus always decodes at 48 kHz, whatever rate
 * the original had.
 */
export function nativeSampleRate(bytes: ArrayBuffer): number | null {
  try {
    const wav = wavSampleRate(bytes);
    if (wav !== null) return wav;
    const v = new DataView(bytes);
    const start = id3Length(v);
    const magic = v.byteLength >= start + 8 ? ascii(v, start, 4) : '';
    if (magic === 'fLaC') return flacRate(v, start + 8);
    if (magic === 'OggS') {
      const packet = 27 + v.getUint8(26);
      const head = ascii(v, packet, 8);
      if (head.slice(1, 7) === 'vorbis') return v.getUint32(packet + 12, true);
      if (head === 'OpusHead') return 48000;
      if (head.slice(1, 5) === 'FLAC') return flacRate(v, packet + 17);
      return null;
    }
    if (v.getUint32(0) === 0x1a45dfa3) {
      // Matroska/WebM: only Opus is recognised (what browsers' MediaRecorder writes).
      return new TextDecoder('latin1')
        .decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 1 << 16)))
        .includes('A_OPUS')
        ? 48000
        : null;
    }
    if (ascii(v, 4, 4) === 'ftyp') {
      // MP4: the AudioSampleEntry 'mp4a' holds the rate as 16.16 fixed point, 28 bytes after its type.
      const text = new TextDecoder('latin1').decode(new Uint8Array(bytes));
      for (let at = text.indexOf('mp4a'); at >= 0; at = text.indexOf('mp4a', at + 4)) {
        const rate = at + 32 <= v.byteLength ? v.getUint32(at + 28) >>> 16 : 0;
        if (rate >= 8000 && rate <= 384000) return rate;
      }
      return null;
    }
    // MP3: the first frame header whose successor is also a valid header (a lone 0xFFE is not proof).
    for (let o = start; o < Math.min(v.byteLength, start + 65536); o++) {
      const frame = mp3Frame(v, o);
      if (!frame) continue;
      const next = frame.length ? mp3Frame(v, o + frame.length) : frame;
      if (next?.rate === frame.rate) return frame.rate;
    }
    return null;
  } catch {
    return null; // truncated header: DataView read past the end
  }
}

/** Average of the channels. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first || channels.length === 1) return first ?? new Float32Array(0);
  const out = new Float32Array(first.length);
  for (const ch of channels)
    for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) + (ch[i] ?? 0);
  const scale = 1 / channels.length;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) * scale;
  return out;
}

const FALLBACK_RATE = 44100;

/** Decode any format the browser supports. The bytes are consumed (detached). */
export async function decodeAudio(bytes: ArrayBuffer): Promise<DecodedAudio> {
  // Decode at the file's own rate so nothing is resampled away; formats nativeSampleRate
  // doesn't know fall back to 44.1 kHz.
  const rate = nativeSampleRate(bytes) ?? FALLBACK_RATE;
  let ctx: OfflineAudioContext;
  try {
    ctx = new OfflineAudioContext(1, 1, rate);
  } catch {
    ctx = new OfflineAudioContext(1, 1, FALLBACK_RATE); // rate outside what this browser supports
  }
  const buffer = await ctx.decodeAudioData(bytes);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    buffer.getChannelData(c),
  );
  return {
    samples: mixToMono(channels),
    sampleRate: buffer.sampleRate,
    duration: buffer.duration,
    buffer,
  };
}

/** Play/pause/seek over one AudioBuffer. The AudioContext is created on first play (a user gesture). */
export class Player {
  onEnded: () => void = () => undefined;
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private offset = 0;
  private startedAt = 0;

  get ready(): boolean {
    return this.buffer !== null;
  }

  get playing(): boolean {
    return this.source !== null;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  /** Current position in seconds. */
  get position(): number {
    if (this.source && this.ctx)
      return Math.min(this.ctx.currentTime - this.startedAt, this.duration);
    return this.offset;
  }

  load(buffer: AudioBuffer): void {
    this.halt();
    this.buffer = buffer;
    this.offset = 0;
  }

  play(): void {
    if (!this.buffer || this.source) return;
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
    if (this.offset >= this.duration) this.offset = 0;
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.ctx.destination);
    source.onended = () => {
      this.source = null;
      this.offset = 0;
      this.onEnded();
    };
    source.start(0, this.offset);
    this.startedAt = this.ctx.currentTime - this.offset;
    this.source = source;
  }

  pause(): void {
    if (!this.source) return;
    this.offset = this.position;
    this.halt();
  }

  seek(t: number): void {
    const wasPlaying = this.playing;
    this.pause();
    this.offset = Math.min(Math.max(t, 0), this.duration);
    if (wasPlaying) this.play();
  }

  private halt(): void {
    if (!this.source) return;
    this.source.onended = null;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
  }
}
