/*
 * The preview player: owns the preview canvas, keeps <video> elements and audio in step with
 * the store's playhead, and redraws when anything changes. One instance per editor.
 */
import { useStudio } from '../store';
import { frameSize, projectDuration } from '../model';
import { ensureAssets, registerFonts } from './assets';
import { AudioPlayer } from './audio';
import { Compositor } from './compositor';
import { PreviewFrames } from './frames';
import { getFx } from './gl';
import { onAiModelReady, segmentFrame } from './ai';
import { onPerfChange, perfProfile, probePerformance } from './perf';

/** "Auto" playback resolution steps (fraction of the on-screen size). */
const SCALE_STEPS = [1, 0.75, 0.5, 0.375, 0.25];
const TIER_RANK = { low: 0, medium: 1, high: 2, ultra: 3 };

let current = null;
export const getPlayer = () => current;

export class Player {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.frames = new PreviewFrames(() => this.invalidate());
    this.audio = new AudioPlayer();
    this.compositor = new Compositor({
      fx: getFx(),
      frames: this.frames,
      segment: (clip, src, t) => segmentFrame(src, t * 1000),
      luts: (id, doc) => doc.luts?.find((l) => l.id === id) || null,
    });
    this.layout = [];
    this.listeners = new Set();
    this.raf = 0;
    this.dirty = true;
    this.lastSetTime = -1;
    this.restartTimer = 0;
    this.fontsKey = '';
    // the frame's on-screen size in CSS pixels (set by the viewer)
    this.view = null;
    // "Auto" playback resolution: starts where the device profile says, steps down when frames run
    // late and back up when there is headroom
    const prof = perfProfile();
    this.autoScale = prof.startScale;
    this.stats = { n: 0, cost: 0, dropped: 0, good: 0 };
    this.lastFrameIdx = -1;
    this.lastTick = 0;
    // the screen's refresh rate, measured from animation frames (60 / 90 / 120 / 144 Hz)
    this.hz = 60;
    this.hzSamples = [];
    // auto frame-rate cap while playing: lowered before the resolution when the device can't keep up
    this.rateCap = Infinity;
    // live numbers for the footer: frames drawn / skipped in the last second while playing
    this.live = { drawn: [], dropped: [] };
    current = this;
    probePerformance();
    // a model finishing its download (e.g. the cutout transitions'): redraw so its result shows
    this.offAi = onAiModelReady(() => this.invalidate());
    this.offPerf = onPerfChange((next, prev) => {
      // battery saver / a slower verdict: drop right away; a better one: let auto climb by itself
      if (TIER_RANK[next.tier] < TIER_RANK[prev.tier]) this.autoScale = Math.min(this.autoScale, next.startScale);
      this.invalidate();
    });
    if (prof.gpu.software && typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('studio.swWarned')) {
      sessionStorage.setItem('studio.swWarned', '1');
      setTimeout(() => useStudio.getState().notify('Your browser is drawing without the GPU (hardware acceleration is off), so playback will be slow. Turn on "Use graphics acceleration when available" in the browser settings and restart it.', 'error'), 1500);
    }

    const s = useStudio.getState();
    this.audio.setMonitor(s.prefs.monitorVolume, s.prefs.monitorMuted);
    this.onDoc(s.doc, null);
    this.unsub = useStudio.subscribe((state, prev) => {
      if (state.doc !== prev.doc) this.onDoc(state.doc, prev.doc);
      if (state.playing !== prev.playing) state.playing ? this.startPlayback() : this.stopPlayback();
      else if (state.playing && state.time !== prev.time && Math.abs(state.time - this.lastSetTime) > 1e-6) {
        // a seek while playing (click / scrub on the timeline): move the clock there right away,
        // so the playback loop doesn't pull the playhead back before the sound restarts
        this.audio.hold(state.time);
        this.lastSetTime = state.time;
        this.restartAudioSoon(0);
        this.invalidate();
      }
      if (state.prefs.monitorVolume !== prev.prefs.monitorVolume || state.prefs.monitorMuted !== prev.prefs.monitorMuted) this.audio.setMonitor(state.prefs.monitorVolume, state.prefs.monitorMuted);
      // while playing the loop itself decides when a new frame is due
      if (state.prefs.previewFps !== prev.prefs.previewFps) this.rateCap = Infinity;
      if ((state.time !== prev.time && !state.playing) || state.prefs.quality !== prev.prefs.quality || state.prefs.proxies !== prev.prefs.proxies || state.prefs.previewFps !== prev.prefs.previewFps) this.invalidate();
    });
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.unsub?.();
    this.offPerf?.();
    this.offAi?.();
    this.audio.stop();
    this.frames.destroy();
    if (current === this) current = null;
  }

  onDoc(doc, prev) {
    if (!doc) return;
    ensureAssets(doc, () => this.invalidate());
    const fontsKey = JSON.stringify(doc.fonts || []);
    if (fontsKey !== this.fontsKey) {
      this.fontsKey = fontsKey;
      registerFonts(doc.fonts).then(() => this.invalidate());
    }
    if (prev && useStudio.getState().playing) this.restartAudioSoon(150);
    this.invalidate();
  }

  /** Re-schedule audio from the current playhead (after edits or seeks while playing). */
  restartAudioSoon(delay) {
    clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      const { doc, time, playing } = useStudio.getState();
      if (playing && doc) this.audio.play(doc, time, projectDuration(doc) + 1);
    }, delay);
  }

  invalidate() {
    this.dirty = true;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setView(width, height) {
    if (this.view?.width === width && this.view?.height === height) return;
    this.view = { width, height };
    this.invalidate();
  }

  /** The playback resolution factor the quality setting asks for right now. */
  playbackScale() {
    const q = useStudio.getState().prefs.quality;
    return q === 'auto' || !q ? this.autoScale : q;
  }

  /**
   * Render size. The canvas matches the pixels it covers on screen (CSS size x devicePixelRatio,
   * never more than the project), so text and edges stay crisp instead of being stretched or
   * squashed by the browser. A paused frame is always full; the quality setting only lowers
   * the resolution while playing.
   */
  renderSize(playing) {
    const { doc } = useStudio.getState();
    const full = frameSize(doc.settings);
    const prof = perfProfile();
    const dpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, prof.dprCap);
    let shown = this.view ? Math.min(1, (this.view.width * dpr) / full.width, (this.view.height * dpr) / full.height) : Math.min(1, 1920 / Math.max(full.width, full.height));
    // while playing, never more pixels than this device's tier handles smoothly
    if (playing) shown = Math.min(shown, prof.previewMax / Math.max(full.width, full.height));
    const k = shown * (playing ? this.playbackScale() : 1);
    return { width: Math.max(2, Math.round(full.width * k)), height: Math.max(2, Math.round(full.height * k)), full };
  }

  /** The size of the frame currently on the canvas (the layout is in these pixels). */
  size() {
    const { doc } = useStudio.getState();
    return { width: this.canvas.width, height: this.canvas.height, full: frameSize(doc.settings) };
  }

  /**
   * How many times a second the preview redraws while playing.
   *  'smooth'   every screen refresh (60 / 90 / 120 / 144 Hz), so 60 fps footage, transitions and
   *             text animations move as smoothly as the screen allows
   *  60         at most 60
   *  'project'  the project's frame rate (what the export renders; lightest)
   * Never below the project's frame rate, and lowered automatically if the device can't keep up.
   */
  drawRate(doc) {
    const projectFps = doc?.settings.fps || 30;
    const pref = useStudio.getState().prefs.previewFps ?? 'smooth';
    // phones: 'smooth' means at most 60. A 90 / 120 Hz panel would otherwise double the decoding,
    // compositing and timeline scrolling, which costs battery and heat for little visible gain
    const screen = perfProfile().mobile ? Math.min(this.hz, 60) : this.hz;
    let want = pref === 'project' ? projectFps : pref === 'smooth' ? screen : Number(pref) || 60;
    want = Math.min(want, this.hz + 1, this.rateCap);
    return Math.max(projectFps, Math.min(240, want));
  }

  /** Measure the refresh rate from the gaps between animation frames (median of recent ones). */
  measureHz(dt) {
    if (!(dt > 2 && dt < 40)) return;
    const h = this.hzSamples;
    h.push(dt);
    if (h.length > 90) h.shift();
    if (h.length < 20 || h.length % 10) return;
    const sorted = [...h].sort((a, b) => a - b);
    const hz = 1000 / sorted[sorted.length >> 1];
    // snap to the usual panel rates
    const common = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
    this.hz = common.reduce((best, v) => (Math.abs(v - hz) < Math.abs(best - hz) ? v : best), 60);
  }

  /**
   * Auto quality, both ways. Every couple of dozen frames: if drawing takes more than its share
   * of a frame, or frames were skipped, first lower the frame rate (display rate -> 60 -> the
   * project's), and only then the playback resolution; with lots of headroom for a few windows,
   * step back up in the reverse order (resolution first: a sharp picture matters most).
   * (Draw time is CPU-side; skipped frames also catch a GPU or decoder that can't keep up.)
   */
  adapt(ms, dropped) {
    const { prefs, doc } = useStudio.getState();
    const q = prefs.quality;
    const autoRes = q === 'auto' || !q;
    const st = this.stats;
    st.n++;
    st.cost += ms;
    st.dropped += dropped;
    if (st.n < 30) return;
    const projectFps = doc?.settings.fps || 30;
    const rate = this.drawRate(doc);
    // leave most of the frame for decoding, audio and the editor's own UI
    const budget = (1000 / rate) * 0.65;
    const avg = st.cost / st.n;
    const dropRate = st.dropped / (st.n + st.dropped);
    const steps = SCALE_STEPS.filter((v) => v >= perfProfile().minScale - 1e-6);
    let i = steps.reduce((best, v, k) => (Math.abs(v - this.autoScale) < Math.abs(steps[best] - this.autoScale) ? k : best), 0);
    const struggling = avg > budget || dropRate > 0.12;
    if (struggling) {
      st.good = 0;
      if (rate > projectFps + 1) {
        // fewer frames first: 144 -> 60 -> the project's rate
        this.rateCap = rate > 61 ? 60 : projectFps;
        this.invalidate();
      } else if (autoRes && i < steps.length - 1) i++;
    } else if (avg < budget * 0.4 && dropRate < 0.02) {
      if (++st.good >= 3) {
        st.good = 0;
        if (autoRes && i > 0) i--;
        else if (this.rateCap !== Infinity) this.rateCap = this.rateCap < 60 ? 60 : Infinity;
      }
    } else st.good = 0;
    if (autoRes && steps[i] !== this.autoScale) {
      this.autoScale = steps[i];
      this.invalidate();
    }
    st.n = st.cost = st.dropped = 0;
  }

  /** For the viewer's quality menu and the footer. */
  perfStatus() {
    const { playing, doc } = useStudio.getState();
    const now = performance.now();
    const keep = (list) => list.filter((x) => now - x < 1000);
    this.live.drawn = keep(this.live.drawn);
    this.live.dropped = keep(this.live.dropped);
    return {
      scale: this.playbackScale(),
      auto: this.autoScale,
      playing,
      fps: playing ? this.live.drawn.length : 0,
      target: playing ? Math.round(this.drawRate(doc)) : doc?.settings.fps || 30,
      hz: this.hz,
      dropped: playing ? this.live.dropped.length : 0,
      width: this.canvas.width,
      height: this.canvas.height,
    };
  }

  async startPlayback() {
    const { doc, time } = useStudio.getState();
    if (!doc) return;
    const end = projectDuration(doc);
    if (time >= end - 0.02) useStudio.getState().setTime(0);
    await this.audio.play(doc, useStudio.getState().time, end + 1);
  }

  stopPlayback() {
    clearTimeout(this.restartTimer);
    this.stats.n = this.stats.cost = this.stats.dropped = 0;
    this.lastFrameIdx = -1;
    this.audio.stop();
    this.frames.pauseAll();
    this.invalidate();
  }

  loop(ts) {
    this.raf = requestAnimationFrame(this.loop);
    if (this.lastRaf) this.measureHz(ts - this.lastRaf);
    this.lastRaf = ts;
    const state = useStudio.getState();
    const { doc, playing, prefs } = state;
    if (!doc) return;
    if (playing) {
      const end = projectDuration(doc);
      let t = this.audio.now();
      if (t >= end) {
        if (prefs.loop && end > 0) {
          this.lastSetTime = 0;
          state.setTime(0);
          this.audio.play(doc, 0, end + 1);
          t = 0;
        } else {
          this.lastSetTime = end;
          state.setTime(end);
          state.setPlaying(false);
          return;
        }
      }
      // draw once per preview frame: by default every screen refresh (smooth 60 / 120 fps
      // playback of the real clip), or the project's rate when that's chosen or the device is slow
      const fps = this.drawRate(doc);
      const fi = Math.floor(t * fps + 1e-6);
      const now = performance.now();
      const dt = this.lastTick ? now - this.lastTick : 0;
      const stalled = this.lastTick && dt > 250; // tab in the background, a breakpoint...
      this.lastTick = now;
      if (fps >= this.hz - 1) {
        // screen rate: draw on every refresh (rounding to the audio clock would skip one now and
        // then and stutter); a refresh is only "dropped" when the browser itself missed one
        const missed = !stalled && dt > (1500 / this.hz) ? Math.round((dt * this.hz) / 1000) - 1 : 0;
        this.pendingDrop = this.lastFrameIdx >= 0 ? missed : 0;
        this.lastFrameIdx = fi;
        this.dirty = true;
      } else if (fi !== this.lastFrameIdx) {
        this.pendingDrop = this.lastFrameIdx >= 0 && !stalled && fi > this.lastFrameIdx + 1 ? fi - this.lastFrameIdx - 1 : 0;
        this.lastFrameIdx = fi;
        this.dirty = true;
      }
      // the playhead, timecode and timeline follow the store's time: on phones only move them when a
      // new frame is shown (each update re-renders those parts of the UI and scrolls the timeline)
      if (this.dirty || !perfProfile().mobile) {
        this.lastSetTime = t;
        state.setTime(t);
      }
    } else this.lastTick = 0;
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  }

  draw() {
    const { doc, time, playing, prefs } = useStudio.getState();
    const { width, height } = this.renderSize(playing);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    // paused, show exactly the frame the playhead is on (the one the timecode names and the
    // export renders), not a point somewhere inside it
    const fps = doc.settings.fps || 30;
    const t = playing ? time : Math.floor(time * fps + 1e-6) / fps;
    this.frames.maxSide = Math.max(640, Math.min(perfProfile().previewMax, Math.max(width, height)));
    const t0 = performance.now();
    this.frames.sync(doc, t, playing, prefs.proxies);
    try {
      // full-quality scaling unless the device is already on reduced resolution
      const smoothing = !playing || (this.playbackScale() >= 0.75 && perfProfile().tier !== 'low') ? 'high' : 'medium';
      this.layout = this.compositor.render(this.ctx, doc, t, width, height, { preview: true, playing, smoothing });
    } catch (e) {
      console.error('[studio] render failed', e);
    }
    if (playing) {
      const now = performance.now();
      this.live.drawn.push(now);
      if (this.live.drawn.length > 400) this.live.drawn.splice(0, 200);
      if (this.live.dropped.length > 400) this.live.dropped.splice(0, 200);
      for (let i = 0; i < (this.pendingDrop || 0) && i < 120; i++) this.live.dropped.push(now);
      this.adapt(now - t0, this.pendingDrop || 0);
      this.pendingDrop = 0;
    }
    // the frame size the layout boxes are measured in (the align tools need it)
    this.layoutSize = { w: width, h: height };
    for (const fn of this.listeners) fn(this.layout, width, height);
  }

  /** The drawable currently shown for a clip (for auto colour, colour picking). */
  sourceFor(clip) {
    if (clip.kind === 'video') return this.frames.frame(clip);
    return null;
  }

  levels() {
    return this.audio.levels();
  }
}
