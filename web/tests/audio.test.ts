import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mixToMono, wavSampleRate } from '../src/ui/audio';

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
