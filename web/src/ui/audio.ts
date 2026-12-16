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
  // shortcut: only WAV headers give the native rate; other formats are decoded (resampled) at
  // 44.1 kHz, so a 48 kHz MP3 loses its 22.05-24 kHz band. Parse FLAC/OGG/MP3 headers if needed.
  const rate = wavSampleRate(bytes) ?? FALLBACK_RATE;
  const buffer = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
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
