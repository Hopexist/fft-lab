import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mixToMono, nativeSampleRate, wavSampleRate } from '../src/ui/audio';

function bytesOf(path: string): ArrayBuffer {
  const b = readFileSync(new URL(path, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

describe('wavSampleRate', () => {
  it.each(['linear-chirp', 'log-chirp', 'chord', 'am-fm'])('reads 22050 Hz from %s.wav', (name) => {
    expect(wavSampleRate(bytesOf(`../public/samples/${name}.wav`))).toBe(22050);
  });

  it('skips chunks before fmt (with odd-size padding)', () => {
    const v = new DataView(new ArrayBuffer(12 + 8 + 3 + 1 + 24));
    const tag = (o: number, s: string): void =>
      [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    tag(0, 'RIFF');
    tag(8, 'WAVE');
    tag(12, 'LIST');
    v.setUint32(16, 3, true);
    tag(24, 'fmt ');
    v.setUint32(28, 16, true);
    v.setUint32(36, 48000, true);
    expect(wavSampleRate(v.buffer)).toBe(48000);
  });

  it('returns null for non-WAV or truncated data', () => {
    expect(wavSampleRate(new TextEncoder().encode('ID3 not a wav file').buffer)).toBeNull();
    expect(wavSampleRate(new ArrayBuffer(4))).toBeNull();
    expect(wavSampleRate(bytesOf('../public/samples/chord.wav').slice(0, 26))).toBeNull();
  });
});

describe('mixToMono', () => {
  it('averages channels and passes mono through', () => {
    expect([...mixToMono([Float32Array.from([1, 0]), Float32Array.from([0, 1])])]).toEqual([
      0.5, 0.5,
    ]);
    const mono = Float32Array.from([1, 2]);
    expect(mixToMono([mono])).toBe(mono);
    expect(mixToMono([]).length).toBe(0);
  });
});

describe('nativeSampleRate', () => {
  const bytes = (...parts: Array<string | number[]>): ArrayBuffer => {
    const out: number[] = [];
    for (const p of parts)
      out.push(...(typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p));
    return Uint8Array.from(out).buffer;
  };
  const u32le = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
  const u32be = (n: number): number[] => u32le(n).reverse();
  const zeros = (n: number): number[] => new Array<number>(n).fill(0);
  /** An Ogg page whose first packet is `packet` (27-byte header + one segment). */
  const ogg = (packet: Array<string | number[]>): ArrayBuffer =>
    bytes('OggS', zeros(22), [1, 64], ...packet, zeros(40));
  /** STREAMINFO body: 10 bytes, then the 20-bit rate, then the rest. */
  const streaminfo = (rate: number): number[] => [
    ...zeros(10),
    rate >>> 12,
    (rate >>> 4) & 255,
    (rate & 15) << 4,
    ...zeros(21),
  ];

  it('WAV still goes through the fmt chunk', () => {
    expect(nativeSampleRate(bytesOf('../public/samples/chord.wav'))).toBe(22050);
  });

  it('FLAC, with or without a leading ID3 tag', () => {
    expect(nativeSampleRate(bytes('fLaC', [0, 0, 0, 34], streaminfo(96000)))).toBe(96000);
    expect(
      nativeSampleRate(
        bytes('ID3', [3, 0, 0, 0, 0, 0, 2], zeros(2), 'fLaC', [0, 0, 0, 34], streaminfo(44100)),
      ),
    ).toBe(44100);
  });

  it('Ogg: Vorbis, Opus (always 48 kHz) and FLAC', () => {
    expect(nativeSampleRate(ogg(['\x01vorbis', zeros(4), [2], u32le(32000)]))).toBe(32000);
    expect(nativeSampleRate(ogg(['OpusHead', [1, 2], zeros(2), u32le(16000)]))).toBe(48000);
    expect(
      nativeSampleRate(ogg(['\x7fFLAC', [1, 0, 0, 1], 'fLaC', [0, 0, 0, 34], streaminfo(88200)])),
    ).toBe(88200);
  });

  it('MP3: needs two consecutive frame headers', () => {
    const v1 = [0xff, 0xfb, 0x90, 0x00]; // MPEG-1 Layer III, 128 kbit/s, 44.1 kHz: frames of 417 bytes
    expect(
      nativeSampleRate(bytes('ID3', [4, 0, 0, 0, 0, 0, 0], v1, zeros(413), v1, zeros(413))),
    ).toBe(44100);
    const v2 = [0xff, 0xf3, 0x84, 0x00]; // MPEG-2 Layer III, 64 kbit/s, 24 kHz: frames of 192 bytes
    expect(nativeSampleRate(bytes(zeros(5), v2, zeros(188), v2, zeros(188)))).toBe(24000);
    expect(nativeSampleRate(bytes(v1, zeros(800)))).toBeNull(); // a lone sync word
  });

  it('MP4/M4A: the mp4a sample entry', () => {
    expect(
      nativeSampleRate(
        bytes(u32be(20), 'ftypM4A ', zeros(8), 'mp4a', zeros(24), u32be(48000 * 65536), zeros(8)),
      ),
    ).toBe(48000);
  });

  it('WebM/Opus, unknown formats and damaged headers', () => {
    expect(nativeSampleRate(bytes([0x1a, 0x45, 0xdf, 0xa3], zeros(20), 'A_OPUS', zeros(8)))).toBe(
      48000,
    );
    expect(nativeSampleRate(bytes([0x1a, 0x45, 0xdf, 0xa3], zeros(20), 'A_VORBIS'))).toBeNull();
    expect(nativeSampleRate(bytes('not audio at all', zeros(64)))).toBeNull();
    expect(nativeSampleRate(bytes('fLaC', [0, 0, 0, 34]))).toBeNull(); // truncated STREAMINFO
    expect(nativeSampleRate(new ArrayBuffer(0))).toBeNull();
  });
});
