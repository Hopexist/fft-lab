/**
 * STFT and pooling off the main thread.
 *
 * 'stft' computes the dB spectrogram and keeps it here; only its shape goes back. 'pool'
 * max-pools the kept grid onto a width x height image for the current frequency scale and
 * transfers that (screen-sized) array back. The time-pooling pass is cached per width, so
 * switching between linear and log only redoes the cheap frequency pass. The page cancels
 * a running STFT by terminating the worker.
 */

import { spectrogramDb } from '../dsp/stft';
import type { WindowName } from '../dsp/windows';
import { createPlan } from '../fft/plan';
import { poolColumns, poolRows, type FreqScale, type Geometry } from '../ui/scale';

export type WorkerRequest =
  | {
      type: 'stft';
      job: number;
      samples: Float32Array;
      sampleRate: number;
      frameLen: number;
      hop: number;
      window: WindowName;
    }
  | { type: 'pool'; job: number; width: number; height: number; scale: FreqScale };

export type WorkerResponse =
  | { type: 'progress'; job: number; fraction: number }
  | { type: 'done'; job: number; frames: number; bins: number; route: string; ms: number }
  | {
      type: 'pooled';
      job: number;
      pooled: Float32Array;
      width: number;
      height: number;
      scale: FreqScale;
    }
  | { type: 'error'; job: number; message: string };

let grid: { job: number; db: Float32Array; geometry: Omit<Geometry, 'scale'> } | null = null;
let columns: { width: number; data: Float32Array } | null = null;

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer });
}

function handle(msg: WorkerRequest): void {
  if (msg.type === 'stft') {
    const { job, samples, sampleRate, frameLen, hop, window } = msg;
    const start = performance.now();
    const { db, frames, bins } = spectrogramDb(samples, {
      frameLen,
      hop,
      window,
      onProgress: (fraction) => post({ type: 'progress', job, fraction }),
    });
    const duration = samples.length / sampleRate;
    grid = { job, db, geometry: { sampleRate, frameLen, hop, frames, bins, duration } };
    columns = null;
    const route = createPlan(frameLen, { kind: 'real' }).description;
    post({ type: 'done', job, frames, bins, route, ms: performance.now() - start });
    return;
  }
  const { job, width, height, scale } = msg;
  if (grid?.job !== job) return; // a newer STFT replaced the grid this request was for
  const g: Geometry = { ...grid.geometry, scale };
  if (columns?.width !== width) columns = { width, data: poolColumns(grid.db, g, width) };
  const pooled = poolRows(columns.data, g, width, height);
  post({ type: 'pooled', job, pooled, width, height, scale }, [pooled.buffer]);
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  try {
    handle(e.data);
  } catch (err) {
    post({
      type: 'error',
      job: e.data.job,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
