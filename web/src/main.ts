import './style.css';
import type { WindowName } from './dsp/windows';
import { animate, bindToggle, motion } from './motion/browser';
import { enterPage, morphMarker } from './motion/tabs';
import { decodeAudio, Player } from './ui/audio';
import { formatClock, type ColormapName, type FreqScale } from './ui/scale';
import { SpectrogramView, type Display } from './ui/spectrogram';
import type { WorkerRequest, WorkerResponse } from './workers/fft.worker';

const SAMPLES = [
  { id: 'linear-chirp', label: 'Linear chirp' },
  { id: 'log-chirp', label: 'Log chirp' },
  { id: 'chord', label: 'Chord' },
  { id: 'am-fm', label: 'AM/FM tone' },
] as const;
const FILE_OPTION = 'file';
const READOUT_HINT =
  'Point at the spectrogram to read time, frequency and level. The level is the peak: the loudest value under that pixel.';

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`#${id} is missing or not a ${type.name}`);
  return el;
}

const ui = {
  source: byId('source', HTMLElement),
  records: byId('records', HTMLDivElement),
  open: byId('open', HTMLButtonElement),
  file: byId('file', HTMLInputElement),
  route: byId('route', HTMLParagraphElement),
  progress: byId('progress', HTMLProgressElement),
  readout: byId('readout', HTMLParagraphElement),
  play: byId('play', HTMLButtonElement),
  playLabel: byId('play-label', HTMLSpanElement),
  clock: byId('clock', HTMLSpanElement),
  export: byId('export', HTMLButtonElement),
  fftSize: byId('fft-size', HTMLSelectElement),
  overlap: byId('overlap', HTMLSelectElement),
  window: byId('window', HTMLSelectElement),
  dbMin: byId('db-min', HTMLInputElement),
  dbMax: byId('db-max', HTMLInputElement),
  dbMinOut: byId('db-min-out', HTMLOutputElement),
  dbMaxOut: byId('db-max-out', HTMLOutputElement),
  colormap: byId('colormap', HTMLSelectElement),
  repo: byId('repo', HTMLAnchorElement),
  motion: byId('motion', HTMLSelectElement),
};

function display(): Display {
  const scale = document.querySelector<HTMLInputElement>('input[name="scale"]:checked');
  return {
    dbMin: Number(ui.dbMin.value),
    dbMax: Number(ui.dbMax.value),
    colormap: ui.colormap.value as ColormapName,
    scale: (scale?.value ?? 'linear') as FreqScale,
  };
}

function analysis(): { frameLen: number; hop: number; window: WindowName } {
  const frameLen = Number(ui.fftSize.value);
  const hop = Math.max(1, Math.round(frameLen * (1 - Number(ui.overlap.value))));
  return { frameLen, hop, window: ui.window.value as WindowName };
}

const view = new SpectrogramView(
  byId('plot', HTMLDivElement),
  byId('image', HTMLCanvasElement),
  byId('overlay', HTMLCanvasElement),
  display(),
);
const player = new Player();

// --- audio source --------------------------------------------------------------------

interface Clip {
  name: string;
  samples: Float32Array;
  sampleRate: number;
  duration: number;
}
let clip: Clip | null = null;
let userFile: File | null = null;
let loadToken = 0;

async function load(
  name: string,
  bytes: () => Promise<ArrayBuffer>,
  onError?: () => void,
): Promise<void> {
  const token = ++loadToken;
  ui.route.textContent = `Loading ${name}…`;
  if (!clip) view.setMessage('Loading…');
  try {
    const audio = await decodeAudio(await bytes());
    if (token !== loadToken) return; // a newer load started meanwhile
    clip = { name, samples: audio.samples, sampleRate: audio.sampleRate, duration: audio.duration };
    player.load(audio.buffer);
    syncPlay();
    ui.export.disabled = false;
    updateTransport();
    sweepPlay();
    startStft();
  } catch (err) {
    if (token !== loadToken) return;
    const reason = err instanceof Error ? err.message : String(err);
    ui.route.textContent = `Could not load ${name}: ${reason}`;
    if (!clip) view.setMessage('No audio loaded');
    plotFx?.glitch(ui.route);
    onError?.();
  }
}

function loadSample(id: string): void {
  const entry = SAMPLES.find((s) => s.id === id);
  if (!entry) return;
  void load(entry.label, async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}samples/${id}.wav`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.arrayBuffer();
  });
}

function loadFile(file: File): void {
  if (currentTab() !== 'spectrogram') location.hash = 'spectrogram';
  userFile = file;
  let input = ui.records.querySelector<HTMLInputElement>(`input[value="${FILE_OPTION}"]`);
  if (!input) {
    const record = document.createElement('label');
    record.className = 'record own';
    input = Object.assign(document.createElement('input'), { type: 'radio', name: 'clip' });
    input.value = FILE_OPTION;
    const disc = document.createElement('span');
    disc.className = 'disc';
    const text = document.createElement('span');
    text.className = 'record-name';
    record.append(input, disc, text);
    ui.records.append(record);
  }
  const name = input.parentElement?.querySelector('.record-name');
  if (name) name.textContent = file.name;
  if (input.parentElement) input.parentElement.title = `Your file: ${file.name}`;
  input.checked = true;
  void load(
    file.name,
    () => file.arrayBuffer(),
    () => plotFx?.shake(ui.source),
  );
}

ui.records.addEventListener('change', (e) => {
  if (!(e.target instanceof HTMLInputElement)) return;
  if (e.target.value === FILE_OPTION) {
    if (userFile) loadFile(userFile);
  } else {
    loadSample(e.target.value);
  }
});
ui.open.addEventListener('click', () => ui.file.click());
ui.file.addEventListener('change', () => {
  const file = ui.file.files?.[0];
  if (file) loadFile(file);
  ui.file.value = '';
});

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) document.body.classList.remove('dragging');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const file = e.dataTransfer?.files[0];
  if (file) loadFile(file);
});

// --- STFT and pooling in the worker -------------------------------------------------

let worker: Worker | null = null;
let busy = false;
/** Lets the canvas effects run again once the STFT is done. */
let releaseMotion: (() => void) | null = null;
let jobId = 0;
let job: (Clip & { frameLen: number; hop: number }) | null = null;
/** Newest pool request not yet sent. One is in flight at a time, so resize bursts coalesce. */
let poolWanted: { width: number; height: number; scale: FreqScale } | null = null;
let poolInFlight = false;

function setBusy(value: boolean): void {
  busy = value;
  if (value) {
    releaseMotion ??= motion.hold('stft');
  } else {
    releaseMotion?.();
    releaseMotion = null;
  }
}

function spawnWorker(): Worker {
  const w = new Worker(new URL('./workers/fft.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<WorkerResponse>) => onWorkerMessage(e.data);
  w.onerror = (e) => {
    setBusy(false);
    poolInFlight = false;
    ui.progress.hidden = true;
    ui.route.textContent = `STFT worker failed: ${e.message}`;
  };
  return w;
}

function send(request: WorkerRequest, transfer: Transferable[] = []): void {
  worker?.postMessage(request, transfer);
}

function pumpPool(): void {
  if (!worker || busy || poolInFlight || !poolWanted) return;
  send({ type: 'pool', job: jobId, ...poolWanted });
  poolWanted = null;
  poolInFlight = true;
}

view.requestPool = (width, height, scale) => {
  poolWanted = { width, height, scale };
  pumpPool();
};

/** (Re)compute the spectrogram; a run still in progress is cancelled by killing its worker. */
function startStft(): void {
  if (!clip) return;
  if (busy && worker) {
    worker.terminate();
    worker = null;
  }
  if (!worker) {
    worker = spawnWorker();
    poolInFlight = false;
  }
  const { frameLen, hop, window } = analysis();
  const samples = clip.samples.slice(); // transferred to the worker; the page keeps its copy
  job = { ...clip, frameLen, hop };
  setBusy(true);
  ui.progress.value = 0;
  ui.progress.hidden = false;
  ui.route.textContent = `Computing ${frameLen}-point STFT…`;
  const { sampleRate } = clip;
  send({ type: 'stft', job: ++jobId, samples, sampleRate, frameLen, hop, window }, [
    samples.buffer,
  ]);
}

function onWorkerMessage(msg: WorkerResponse): void {
  if (msg.type === 'pooled') {
    poolInFlight = false;
    if (msg.job === jobId) view.setPooled(msg.pooled, msg.width, msg.height, msg.scale);
    pumpPool();
    return;
  }
  if (msg.job !== jobId || !job) return;
  if (msg.type === 'progress') {
    ui.progress.value = msg.fraction;
    return;
  }
  setBusy(false);
  ui.progress.hidden = true;
  if (msg.type === 'error') {
    poolInFlight = false;
    ui.route.textContent = `Spectrogram failed: ${msg.message}`;
    return;
  }
  const { sampleRate, duration, frameLen, hop } = job;
  view.setData({ frames: msg.frames, bins: msg.bins, sampleRate, frameLen, hop, duration });
  const frames = msg.frames.toLocaleString('en-US');
  ui.route.textContent = `${msg.route} · hop ${hop} · ${frames} frames · STFT ${Math.round(msg.ms)} ms`;
  plotFx?.typeText(ui.route);
}

for (const el of [ui.fftSize, ui.overlap, ui.window]) el.addEventListener('change', startStft);

// --- display controls ----------------------------------------------------------------

const MIN_DB_SPAN = 10;

function onDbInput(changed: 'min' | 'max'): void {
  let lo = Number(ui.dbMin.value);
  let hi = Number(ui.dbMax.value);
  if (hi - lo < MIN_DB_SPAN) {
    if (changed === 'min') {
      hi = lo + MIN_DB_SPAN;
      ui.dbMax.value = String(hi);
    } else {
      lo = hi - MIN_DB_SPAN;
      ui.dbMin.value = String(lo);
    }
  }
  ui.dbMinOut.value = `${lo} dB`;
  ui.dbMaxOut.value = `${hi} dB`;
  view.setDisplay(display());
}

ui.dbMin.addEventListener('input', () => onDbInput('min'));
ui.dbMax.addEventListener('input', () => onDbInput('max'));
ui.colormap.addEventListener('change', () => view.setDisplay(display()));
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="scale"]')) {
  radio.addEventListener('change', () => view.setDisplay(display()));
}

// --- playback ------------------------------------------------------------------------

function updateTransport(): void {
  ui.play.dataset.playing = String(player.playing);
  ui.playLabel.textContent = player.playing ? 'Pause' : 'Play';
  ui.clock.textContent = `${formatClock(player.position)} / ${formatClock(player.duration)}`;
  view.setPlayhead(player.ready ? player.position : null, player.playing && motion.loops);
  spinRecord();
}

/** Turn the chosen record so the moment being heard is at the top; one turn per clip. */
function spinRecord(): void {
  const disc = ui.records.querySelector<HTMLElement>('input:checked + .disc');
  if (!disc) return;
  const turn = motion.level === 'on' && player.duration ? player.position / player.duration : 0;
  disc.style.rotate = `${-turn}turn`;
}

function tick(): void {
  updateTransport();
  if (player.playing) requestAnimationFrame(tick);
}

/** No playback while a benchmark runs: decoding, drawing and audio would share its CPU. */
function syncPlay(): void {
  ui.play.disabled = !player.ready || motion.held('benchmark');
}
motion.subscribe(syncPlay);

/** One pass of light: the clip is ready to play. */
function sweepPlay(): void {
  animate(
    ui.play,
    { transform: ['translateX(-100%)', 'translateX(100%)'] },
    { duration: 700, easing: 'ease-in-out', pseudoElement: '::after' },
  );
}

function togglePlay(): void {
  if (ui.play.disabled) return;
  if (player.playing) {
    player.pause();
  } else {
    player.play();
    wakeHeader();
    requestAnimationFrame(tick);
  }
  updateTransport();
}

player.onEnded = updateTransport;
ui.play.addEventListener('click', togglePlay);
view.onSeek = (t) => {
  player.seek(t);
  updateTransport();
};
view.onReadout = (r) => {
  ui.readout.textContent = r
    ? `t ${r.time.toFixed(2)} s · f ${Math.round(r.freq).toLocaleString('en-US')} Hz · peak ${r.db.toFixed(1)} dB`
    : READOUT_HINT;
};

document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || currentTab() !== 'spectrogram') return;
  const t = e.target;
  const interactive =
    t instanceof HTMLInputElement ||
    t instanceof HTMLSelectElement ||
    t instanceof HTMLButtonElement ||
    (t instanceof HTMLElement && t.tagName === 'SUMMARY');
  if (interactive) return; // those handle Space themselves
  e.preventDefault();
  togglePlay();
});

// --- export --------------------------------------------------------------------------

async function exportPng(): Promise<void> {
  if (!clip) return;
  const blob = await view.exportPng();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const base = clip.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-');
  a.download = `${base}-N${analysis().frameLen}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

ui.export.addEventListener('click', () => {
  exportPng().catch((err: unknown) => {
    ui.route.textContent = `Export failed: ${err instanceof Error ? err.message : String(err)}`;
  });
});

// --- tabs --------------------------------------------------------------------------

const TABS = ['spectrogram', 'benchmark', 'explainer'] as const;
type TabId = (typeof TABS)[number];
/** The other tabs load on first visit, so the spectrogram page never downloads them. */
interface TabModule {
  mount(root: HTMLElement): void;
  /** Plays once, after the tab is first on screen. */
  entrance(root: HTMLElement): void;
}
const LAZY_TABS: Record<Exclude<TabId, 'spectrogram'>, () => Promise<TabModule>> = {
  benchmark: () => import('./ui/benchmark'),
  explainer: () => import('./ui/explainer'),
};
const mounted = new Set<TabId>(['spectrogram']);

function currentTab(): TabId {
  return TABS.find((t) => `#${t}` === location.hash) ?? 'spectrogram';
}

let shown: TabId | null = null;
/** How long the old tab stays while the next one's code arrives, before showing "Loading…". */
const PATIENCE_MS = 250;

function markTab(tab: TabId): HTMLAnchorElement | null {
  let current: HTMLAnchorElement | null = null;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('nav .tab')) {
    if (link.hash === `#${tab}`) {
      current = link;
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
  return current;
}

async function showTab(): Promise<void> {
  const tab = currentTab();
  const before = document.querySelector<HTMLAnchorElement>('nav .tab[aria-current]');
  const link = markTab(tab);
  if (before && link) morphMarker(byId('tabs', HTMLElement), before, link);
  document.title = `fft-lab · ${tab}`;
  if (tab !== 'spectrogram' && player.playing) {
    player.pause();
    updateTransport();
  }
  // First visit only, so opening another tab directly doesn't download 260 KB of audio.
  if (tab === 'spectrogram' && loadToken === 0) loadSample(SAMPLES[0].id);

  const root = byId(`tab-${tab}`, HTMLElement);
  const reveal = (): void => {
    for (const t of TABS) byId(`tab-${t}`, HTMLElement).hidden = t !== tab;
    if (shown && shown !== tab && link) enterPage(shown, tab, link, root);
    shown = tab;
  };
  if (tab === 'spectrogram' || mounted.has(tab)) {
    reveal();
    return;
  }

  const loading = LAZY_TABS[tab]();
  const mount = (m: TabModule): void => {
    if (mounted.has(tab)) return; // left and came back while it loaded
    mounted.add(tab);
    root.textContent = '';
    m.mount(root);
  };
  try {
    const ready = await Promise.race([
      loading,
      new Promise<null>((resolve) => setTimeout(resolve, shown ? PATIENCE_MS : 0, null)),
    ]);
    if (currentTab() !== tab) return; // a newer click won
    if (ready) {
      mount(ready);
      reveal();
    } else {
      root.textContent = 'Loading…';
      reveal();
      mount(await loading);
    }
    (await loading).entrance(root);
  } catch (err) {
    mounted.delete(tab); // the next visit tries again
    root.textContent = `Could not load this tab: ${err instanceof Error ? err.message : String(err)}`;
    if (currentTab() === tab) reveal();
  }
}

window.addEventListener('hashchange', () => void showTab());
// Start fetching a tab as soon as the pointer or focus reaches its link.
for (const link of document.querySelectorAll<HTMLAnchorElement>('nav .tab')) {
  const tab = TABS.find((t) => link.hash === `#${t}`);
  if (!tab || tab === 'spectrogram') continue;
  // A failed fetch is reported when the tab is opened.
  const prefetch = (): void => void LAZY_TABS[tab]().catch(() => undefined);
  link.addEventListener('pointerenter', prefetch, { once: true });
  link.addEventListener('focus', prefetch, { once: true });
}

// --- effects (loaded once the page is up) ----------------------------------------------

let wakeHeader = (): void => undefined;

let plotFx: typeof import('./motion/plot') | null = null;
view.onNewImage = (image, background) => plotFx?.revealDots(image, background);

async function loadPlotEffects(): Promise<void> {
  plotFx = await import('./motion/plot');
}

async function loadHeader(): Promise<void> {
  const { startHeader, swapTitle } = await import('./motion/header');
  wakeHeader = startHeader(byId('mark', HTMLCanvasElement), byId('grid', HTMLCanvasElement), () =>
    clip && player.playing ? { ...clip, position: player.position } : null,
  );
  wakeHeader();
  swapTitle(byId('title', HTMLElement));
}
// Decoration only: if it fails to load, the page works without it.
window.addEventListener('load', () => {
  void loadPlotEffects().catch(() => undefined);
  // The header can wait until the page has nothing else to do. (Safari has no idle callback.)
  const whenIdle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300));
  whenIdle(() => void loadHeader().catch(() => undefined));
});

// --- start-up ------------------------------------------------------------------------

if (import.meta.env.VITE_REPO_URL) {
  ui.repo.href = import.meta.env.VITE_REPO_URL;
  ui.repo.hidden = false;
}
if (window.matchMedia('(min-width: 900px)').matches) {
  for (const d of document.querySelectorAll('details')) d.open = true;
}
ui.readout.textContent = READOUT_HINT;
onDbInput('min');
bindToggle(ui.motion);
void showTab();
