/*
 * Keeps heavy effects from freezing a phone.
 *
 * A phone's GPU also draws the page: buttons, scrolling, the browser itself. Given more effect work
 * than it can do, the whole screen stops, and JavaScript never sees it, because drawing only queues
 * the work. So on phones the player
 *   1. waits for the GPU (a fence) before it sends more heavy frames: one at a time, or two while it
 *      keeps up, so work never piles up,
 *   2. learns from the time that took how fast this GPU is, and picks the resolution of the next
 *      frame from what its effects cost (LEVELS),
 *   3. steps down when the GPU context is lost, and when it happens again leaves effects out of the
 *      preview (never out of the project or the export) until the user asks for them, and
 *   4. remembers on the device that a heavy frame was being drawn: if the page dies there, the project
 *      opens without effects instead of freezing again.
 * Computers don't use any of it.
 */
import { create } from 'zustand';
import { clipEnd, hasGlass, sourceTimeAt } from '../model';
import { GFX_BY_TYPE, LIGHT_COST, fxCost, isPictureFx } from './gfx/effects';
import { transitionWindow } from './catalog';
import { onContextLost, perfProfile } from './perf';
import { blameGpu, gpuDevice, gpuStatus } from './gpu/device';
import { withEssentials } from '../advanced/essentials';

/** What the viewer shows about it: preparing: an effect's shader compiles; off: null | 'slow' | 'reopened'. */
export const usePreviewGuard = create(() => ({ preparing: false, off: null }));
const show = (patch) => {
  const s = usePreviewGuard.getState();
  if (Object.keys(patch).some((k) => s[k] !== patch[k])) usePreviewGuard.setState(patch);
};

/** Steps down: the size of the frame, and of the effects inside it (text and edges stay sharper). */
export const LEVELS = [
  { canvas: 1, fx: 1 },
  { canvas: 1, fx: 0.5 },
  { canvas: 0.75, fx: 0.5 },
  { canvas: 0.5, fx: 0.5 },
  { canvas: 0.5, fx: 0.35 },
  { canvas: 0.35, fx: 0.35 },
];

/** Most copies of a layer Echo / Motion Blur draw in a lite frame. */
export const LITE_ECHOES = 8;
export const LITE_SHUTTER = 4;
/** Effects of the colour pass (gl.js) that read the picture many times: they run at the effect size. */
export const SAMPLED_FX = new Set(['zoomBlur', 'spinBlur', 'motionBlur', 'tiltShift', 'bloom']);

const CANVAS_BLUR = 25; // a 2D canvas blur, about, in texture reads a pixel
const COLOR_PASS = 12;
// frames lighter than this are drawn as ever: no fence, no lower resolution
const HEAVY_WORK = 15;

/** What drawing the clips at `t` costs, in texture reads a pixel: in frame pixels and in effect pixels. */
export function frameWork(doc, t, lite) {
  const out = { canvas: 0, fx: 0 };
  addClips(doc.clips, doc, t, lite, out, 1, 0);
  return out;
}

function addClips(clips, doc, t, lite, out, times, depth) {
  for (const c of clips) {
    if (c.kind === 'audio' || c.hidden || !(t >= c.start && t < clipEnd(c))) continue;
    const gfx = c.fxOff ? [] : (c.gfx || []).filter((e) => e.enabled !== false && GFX_BY_TYPE[e.type]);
    const basic = c.fxOff ? [] : (c.effects || []).filter((e) => e.enabled !== false);
    // how many times the layer itself is drawn
    let m = times;
    const echo = gfx.find((e) => e.type === 'echo');
    if (echo) m *= 1 + Math.min(lite ? LITE_ECHOES : 30, Number(echo.params?.echoes) || 0);
    else if (c.motionBlur && doc.settings?.motionBlur) m *= lite ? LITE_SHUTTER : Math.min(32, doc.settings.shutterSamples || 12);
    out.canvas += 2 * m;
    if (basic.length) out.canvas += COLOR_PASS * m;
    for (const e of basic) {
      if (e.type === 'blur' || e.type === 'glow') out.canvas += CANVAS_BLUR * m;
      else if (SAMPLED_FX.has(e.type)) out.fx += 14 * m;
    }
    const cost = gfx.reduce((sum, e) => sum + (isPictureFx(GFX_BY_TYPE[e.type]) ? fxCost(e.type) : 0), 0);
    if (cost > LIGHT_COST) out.fx += (lite ? cost / 2 : cost) * times;
    else out.canvas += cost * times;
    if (c.bgFill?.type === 'blur') out.canvas += CANVAS_BLUR * m;
    if (c.masks?.length) out.canvas += 10 * c.masks.length * times;
    // the layer's outline again, and a blur of a small copy of what is behind it
    if (hasGlass(c)) out.canvas += 14 * times;
    const tr = c.transitionIn;
    if (tr?.type && tr.duration > 0) {
      const w = transitionWindow(c.start, tr);
      if (t >= w.from && t < w.to) out.canvas += 20;
    }
    if (c.nested?.clips && depth < 4) addClips(c.kind === 'compound' ? withEssentials(c) : c.nested.clips, doc, sourceTimeAt(c, t - c.start), lite, out, m, depth + 1);
  }
}

const isHeavy = (w) => w.canvas + w.fx > HEAVY_WORK;
/** Million texture reads of a frame of `mp` megapixels at a level; own: the size factor it has already. */
const reads = (w, mp, L, own) => {
  const c = Math.min(own, L.canvas);
  return mp * c * c * (w.canvas + w.fx * L.fx * L.fx);
};

// pictures for the Assistant are being drawn on this device: a context lost now is not the effects' fault
let capturing = 0, capturedAt = -1e6;
export function whileCapturing(run) {
  capturing++;
  return Promise.resolve().then(run).finally(() => {
    capturing--;
    capturedAt = performance.now();
  });
}

const MARK = 'studio.fxGuard';
const readMark = () => {
  try {
    return JSON.parse(localStorage.getItem(MARK) || 'null');
  } catch {
    return null;
  }
};
const writeMark = (v) => {
  try {
    if (v) localStorage.setItem(MARK, JSON.stringify(v));
    else localStorage.removeItem(MARK);
  } catch {}
};

// milliseconds per million texture reads, before anything was measured
const START_RATE = { low: 2, medium: 0.8, high: 0.35, ultra: 0.2 };
const MAX_RATE = 40;
const GIVE_UP = 4000; // a frame that never reports back: carry on
const STUCK = 2000;
const QUICK = 60; // frames done within this may overlap: two on their way keeps playback at full rate
const SAMPLES = 16;

export class GpuGuard {
  /** redraw(): the player has to draw again. */
  constructor(redraw) {
    const p = perfProfile();
    this.on = p.mobile;
    this.redraw = redraw;
    this.rate = START_RATE[p.tier] ?? 1;
    this.docId = null;
    this.held = {}; // the level each way of moving is at: play, drag
    this.floor = 0;
    this.strikes = 0;
    this.queue = []; // heavy frames sent and not finished, oldest first
    this.samples = []; // [reads, ms] of the last ones
    this.wait = 8; // ms every frame takes to report back, however little it draws
    this.lastMs = 0; // GPU time of the last heavy frame
    this.engines = [];
    this.unmark = this.unmark.bind(this);
    if (!this.on) return;
    this.offLost = onContextLost((engine) => {
      if (!this.engines.includes(engine)) return;
      this.forget();
      // a context taken from a tab in the background says nothing about the effects
      if (document.hidden || capturing || performance.now() - capturedAt < 2000 || performance.now() - (this.shownAt ?? -1e6) < 3000) setTimeout(this.redraw, 300);
      else this.strike();
    });
    this.onVisible = () => {
      for (const p of this.queue) p.tainted = true;
      if (document.hidden) this.unmark();
      else this.shownAt = performance.now();
    };
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('pagehide', this.unmark);
  }

  destroy() {
    if (!this.on) return;
    this.on = false;
    this.offLost();
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('pagehide', this.unmark);
    this.forget();
    this.unmark();
    show({ preparing: false, off: null });
  }

  /** The project on screen. One that was being drawn when the page died opens without effects. */
  setDoc(id) {
    if (!this.on || !id || id === this.docId) return;
    this.docId = id;
    this.reset();
    const mark = readMark();
    if (mark?.webgpu) blameGpu();
    if (mark?.id === id) show({ off: 'reopened' });
    this.unmark();
  }

  reset() {
    this.held = {};
    this.floor = 0;
    this.strikes = 0;
    show({ off: null });
  }

  get effectsOff() {
    return this.on && !!usePreviewGuard.getState().off;
  }

  /** The GPU has enough to do: don't send another frame yet. */
  get busy() {
    return this.queue.length >= (this.lastMs && this.lastMs < QUICK ? 2 : 1);
  }

  /**
   * How to draw the next frame. mode: 'play' | 'drag' (something is being moved) | 'still'.
   * mp: megapixels of the full-size frame; own: the resolution factor already chosen for it.
   * Returns { level, i, lite, reads, better() } or null (a light frame: draw it as ever).
   */
  plan(doc, t, mode, mp, own, frameMs) {
    if (!this.on) return null;
    const all = frameWork(doc, t, false);
    if (!isHeavy(all)) return null;
    const lite = frameWork(doc, t, true);
    const work = (i) => (mode === 'still' && i === 0 ? all : lite);
    const cost = (i) => reads(work(i), mp, LEVELS[i], own);
    const budget = mode === 'play' ? frameMs * 0.7 : mode === 'drag' ? 28 : 120;
    let i = this.floor;
    while (i < LEVELS.length - 1 && this.rate * cost(i) > budget) i++;
    if (mode !== 'still') {
      // a size that changes back and forth flickers: climb only with room to spare
      const now = performance.now();
      const cur = this.held[mode];
      if (cur && i < cur.i && (now - cur.at < 1500 || this.rate * cost(i) > budget * 0.6)) i = cur.i;
      if (i !== cur?.i) this.held[mode] = { i, at: now };
    }
    return {
      level: LEVELS[i], i, lite: mode !== 'still' || i > 0, reads: cost(i),
      better: () => mode === 'still' && i > this.floor && this.rate * cost(i - 1) <= budget,
    };
  }

  /** Just before a heavy frame is drawn. */
  begin() {
    clearTimeout(this.unmarkTimer);
    if (!this.marked && this.docId) {
      this.marked = true;
      writeMark({ id: this.docId, ...(gpuStatus().on && { webgpu: true }) });
    }
    return performance.now();
  }

  /** The frame was sent: watch the GPU finish it. engines: the engines that may have worked on it. */
  end(t0, plan, engines, canvas) {
    this.engines = engines.filter(Boolean);
    const used = this.engines.filter((e) => e.ran && !e.lost);
    const fresh = used.some((e) => e.fresh); // first use of a shader: the driver still builds it
    for (const e of used) e.ran = e.fresh = false;
    const gls = new Set(used.map((e) => e.gl));
    // canvas blurs run outside WebGL. A small copy of the finished frame, read by WebGL, can only be
    // done after them. (Only Chromium does that without reading the pixels back.)
    const prober = this.engines.find((e) => e.probe && !e.lost);
    if (prober && /Chrome\//.test(navigator.userAgent)) {
      prober.probe(canvas);
      gls.add(prober.gl);
    }
    const fences = [];
    for (const gl of gls) {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (sync) fences.push({ gl, sync });
    }
    // WebGPU has its own way to say that everything sent so far is done
    const gpu = gpuStatus().on ? gpuDevice()?.device : null;
    if (gpu) {
      this.engines.push(gpu);
      const fence = { done: false };
      const done = () => (fence.done = true);
      gpu.queue.onSubmittedWorkDone().then(done, done);
      fences.push(fence);
    }
    this.queue.push({ t0, plan, fences, fresh, tainted: document.hidden, polls: 0, lost: 0 });
    if (this.queue.length === 1) {
      this.lastPoll = performance.now();
      this.timer = setTimeout(() => this.poll(), 4);
    }
  }

  poll() {
    const now = performance.now();
    // time the page itself was busy is not the GPU's
    const gap = Math.max(0, now - this.lastPoll - 50);
    this.lastPoll = now;
    for (const p of this.queue) {
      p.lost += gap;
      p.polls++;
    }
    while (this.queue.length) {
      const p = this.queue[0];
      const waiting = p.fences.some(({ gl, sync, done }) => !gl ? !done : !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED);
      if (waiting && now - p.t0 < GIVE_UP) break;
      this.queue.shift();
      this.release(p);
      // a frame that had to wait for the one before it only started when that one was done
      const from = Math.max(p.t0, this.doneAt || 0);
      this.doneAt = now;
      this.learn(p, Math.max(1, now - from - p.lost));
    }
    if (this.queue.length) this.timer = setTimeout(() => this.poll(), 4);
    else {
      clearTimeout(this.unmarkTimer);
      this.unmarkTimer = setTimeout(this.unmark, 1500);
    }
  }

  release(p) {
    for (const { gl, sync } of p.fences) if (gl && !gl.isContextLost()) gl.deleteSync(sync);
  }

  /** Stop waiting for the frames on their way. */
  forget() {
    clearTimeout(this.timer);
    this.queue.forEach((p) => this.release(p));
    this.queue = [];
  }

  /** A frame took `ms`: how fast is this GPU? */
  learn(p, ms) {
    this.lastMs = ms;
    if (p.tainted || p.fresh) return;
    if (ms > STUCK && p.polls > 10) return this.strike();
    const { reads: n, better } = p.plan;
    this.samples.push([n, ms]);
    if (this.samples.length > SAMPLES) this.samples.shift();
    // part of the time is a fixed wait (the screen's rhythm, the browser), not drawing. Frames of
    // different sizes tell the two apart: ms = wait + rate * reads
    const sizes = this.samples.map(([x]) => x);
    if (sizes.length >= 5 && Math.max(...sizes) > Math.min(...sizes) * 1.6) {
      const mx = sizes.reduce((a, b) => a + b, 0) / sizes.length;
      const my = this.samples.reduce((a, [, y]) => a + y, 0) / sizes.length;
      let xy = 0, xx = 0;
      for (const [x, y] of this.samples) (xy += (x - mx) * (y - my)), (xx += (x - mx) ** 2);
      this.wait = Math.max(4, Math.min(50, my - Math.max(0, xy / xx) * mx));
    }
    // quickly when it is slower than thought, slowly when it is faster
    const rate = Math.min(MAX_RATE, Math.max(1, ms - this.wait) / Math.max(0.5, n));
    if (n > 8 || rate < this.rate || ms > 100) this.rate += (rate - this.rate) * (rate > this.rate ? 0.6 : 0.25);
    // a still frame that came quicker than thought can be drawn sharper
    if (better()) this.redraw();
  }

  /** The GPU gave up, or took seconds: smaller frames from now on; the second time, no effects. */
  strike() {
    // one GPU reset takes every context of the page: that is one strike
    const now = performance.now();
    if (now - (this.struckAt ?? -1e6) < 2000) return;
    this.struckAt = now;
    this.strikes++;
    this.rate = Math.min(MAX_RATE, this.rate * 2);
    this.floor = 3;
    this.held = {};
    if (this.strikes >= 2) show({ off: 'slow' });
    setTimeout(this.redraw, 300);
  }

  /** "Show effects": try again, starting small. */
  showEffects() {
    this.reset();
    this.floor = 3;
    this.redraw();
  }

  unmark() {
    clearTimeout(this.unmarkTimer);
    this.marked = false;
    if (readMark()) writeMark(null);
  }

  preparing(on) {
    show({ preparing: !!on });
  }
}
