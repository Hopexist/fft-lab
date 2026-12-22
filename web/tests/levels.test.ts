import { describe, expect, it } from 'vitest';
import { bandEdge, bandLevels } from '../src/motion/levels';

const RATE = 44100;
const tone = (freq: number, amp: number): Float32Array =>
  Float32Array.from({ length: RATE }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / RATE));

describe('bandLevels', () => {
  it.each([200, 1000, 8000])('a %i Hz tone is loudest in the band that holds it', (freq) => {
    const out = new Float32Array(8);
    bandLevels(tone(freq, 1), RATE, 0.5, out);
    const loudest = out.indexOf(Math.max(...out));
    expect(bandEdge(loudest, 8, RATE)).toBeLessThanOrEqual(freq);
    expect(bandEdge(loudest + 1, 8, RATE)).toBeGreaterThan(freq);
  });

  it('maps level in dB: full scale near 1, -35 dB near one half', () => {
    const out = new Float32Array(8);
    bandLevels(tone(1000, 1), RATE, 0.5, out);
    expect(Math.max(...out)).toBeGreaterThan(0.97);
    bandLevels(tone(1000, 10 ** (-35 / 20)), RATE, 0.5, out);
    expect(Math.max(...out)).toBeCloseTo(0.5, 1);
  });

  it('is zero for silence and past the end of the clip', () => {
    const out = new Float32Array(8).fill(1);
    bandLevels(new Float32Array(RATE), RATE, 0.5, out);
    expect([...out]).toEqual(Array(8).fill(0));
    bandLevels(tone(1000, 1), RATE, 9, out);
    expect([...out]).toEqual(Array(8).fill(0));
  });
});
