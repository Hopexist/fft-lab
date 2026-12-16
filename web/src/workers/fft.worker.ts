/**
 * STFT off the main thread. One request in, progress messages, then the dB grid out
 * (its buffer transferred, not copied). The page cancels a run by terminating the worker.
 */

import { spectrogramDb } from '../dsp/stft';
import type { WindowName } from '../dsp/windows';
import { createPlan } from '../fft/plan';

export interface StftRequest {
  id: number;
  samples: Float32Array;
  frameLen: number;
  hop: number;
  window: WindowName;
}

export type StftResponse =
  | { type: 'progress'; id: number; fraction: number }
  | {
      type: 'done';
      id: number;
      db: Float32Array;
      frames: number;
      bins: number;
      route: string;
      ms: number;
    }
  | { type: 'error'; id: number; message: string };

function post(msg: StftResponse, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer });
}

self.onmessage = (e: MessageEvent<StftRequest>) => {
  const { id, samples, frameLen, hop, window } = e.data;
  try {
    const start = performance.now();
    const { db, frames, bins } = spectrogramDb(samples, {
      frameLen,
      hop,
      window,
      onProgress: (fraction) => post({ type: 'progress', id, fraction }),
    });
    const route = createPlan(frameLen, { kind: 'real' }).description;
    post({ type: 'done', id, db, frames, bins, route, ms: performance.now() - start }, [db.buffer]);
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
};
