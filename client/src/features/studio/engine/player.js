/*
 * The preview player: owns the preview canvas, keeps <video> elements and audio in step with
 * the store's playhead, and redraws when anything changes. One instance per editor.
 */
import { create } from 'zustand';
import { layerDoc } from './layerView';
import { openScope, useOpenStudio, useStudio, workRange } from '../store';
import { frameSize, projectDuration } from '../model';
import { compAt, compFrame } from '@framity/shared/studio/comps';
import { ensureAssets, registerFonts } from './assets';
import { AudioPlayer, mixOnlyChange } from './audio';
import { Compositor } from './compositor';
import { cachedFrame, invalidateEdit, invalidateMediaFrames, reportRenderCost } from './ramPreview';
import { onMediaArrived, onSequenceFrame } from '../media';
import { on3DReady } from './three/scene3d';
import { onTransitionReady, prepareTransitions } from './gpuTransitions';
import { useViewerTools } from '../viewerTools';
import { channelFilter } from './layerMath';
import { PreviewFrames } from './frames';
import { getFx } from './gl';
import { gfxEngine } from './gfx/engine';
import { GpuGuard } from './gpuGuard';
import { onAiModelReady, segmentFrame } from './ai';
import { onSoundReady } from './soundFrame';
import { onPerfChange, perfProfile, probePerformance } from './perf';
import { needWebGPU } from './gpu/device';
import { webgpuOnlyEffects } from './gpu/needs';

/** "Auto" playback resolution steps (fraction of the on-screen size). */
const SCALE_STEPS = [1, 0.75, 0.5, 0.375, 0.25];
const TIER_RANK = { low: 0, medium: 1, high: 2, ultra: 3 };

/** The preview's canvas: `key` goes up when a new one has to replace it; trouble: it can't be drawn right now. */
export const usePreviewCanvas = create(() => ({ key: 0, trouble: false }));
const KEPT_SIDE = 640; // the last good picture is held at this size, in case the canvas loses it

let current = null;
export const getPlayer = () => current;

export class Player {
  constructor(canvas) {
    this.attach(canvas);
    this.frames = new PreviewFrames(() => this.invalidate());
    this.audio = new AudioPlayer();
    this.compositor = new Compositor({
      fx: getFx(),
      fxFactory: getFx,
      frames: this.frames,
      segment: (clip, src, t) => segmentFrame(src, t * 1000),
      luts: (id, doc) => doc.luts?.find((l) => l.id === id) || null,
    });
    this.compositor.brushing = true; // the layer the Roto Brush works on shows whole here
    this.layout = [];
    this.listeners = new Set();
    this.raf = 0;
    this.dirty = true;
    // phones: heavy effects only as fast, and as sharp, as the GPU can take
    this.guard = new GpuGuard(() => this.invalidate());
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
    // (weak devices start at the project's rate and climb from there)
    this.rateCap = prof.tier === 'low' ? 0 : Infinity;
    // live numbers for the footer: frames drawn / skipped in the last second while playing
    this.live = { drawn: [], dropped: [] };
    current = this;
    probePerformance();
    // a model finishing its download (e.g. the cutout transitions'): redraw so its result shows
    this.offAi = onAiModelReady(() => this.invalidate());
    // the shader of a GPU transition is ready: until then a dissolve stands in
    this.offTransitions = onTransitionReady(() => this.invalidate());
    // a layer's sound decoded: Audio Spectrum / Waveform can draw it now
    this.offSound = onSoundReady(() => this.invalidate());
    // a file that wasn't on this device yet (cloud download, import) just arrived: show it now
    onSequenceFrame(() => this.invalidate());
    this.offArrived = onMediaArrived((mediaId) => {
      this.frames.retry(mediaId);
      invalidateMediaFrames([mediaId]);
      const doc = useStudio.getState().doc;
      if (doc) ensureAssets(doc, () => this.invalidate());
      this.invalidate();
    });
    this.offPerf = onPerfChange((next, prev) => {
      // battery saver / a slower verdict: drop right away; a better one: let auto climb by itself
      if (TIER_RANK[next.tier] < TIER_RANK[prev.tier]) this.autoScale = Math.min(this.autoScale, next.startScale);
      if (next.tier === 'low' && prev.tier !== 'low') this.rateCap = 0;
      this.invalidate();
    });
    if (prof.gpu.software && typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('studio.swWarned')) {
      sessionStorage.setItem('studio.swWarned', '1');
      setTimeout(() => useStudio.getState().notify('Your browser is drawing without the GPU (hardware acceleration is off), so playback will be slow. Turn on "Use graphics acceleration when available" in the browser settings and restart it.', 'error'), 1500);
    }

    const s = useStudio.getState();
    this.audio.setMonitor(s.prefs.monitorVolume, s.prefs.monitorMuted);
    this.onDoc(s.doc, null);
    this.checkNeeds();
    prepareTransitions(s.doc).catch(() => {});
    // Three.js or a 3D model finished loading: draw again
    this.off3d = on3DReady(() => this.invalidate());
    // the region of interest was taken off: the rest of the picture is out of date
    this.offTools = useViewerTools.subscribe((s, prev) => s.roi !== prev.roi && this.invalidate());
    this.unsub = useStudio.subscribe((state, prev) => {
      if (state.doc !== prev.doc || state.compPath !== prev.compPath) {
        // the composition on screen: an open pre-comp, else the project
        const same = state.compPath === prev.compPath;
        this.onDoc(openScope(state).doc, same ? openScope(prev).doc : null);
      }
      if (state.layerView !== prev.layerView) this.invalidate();
      if (state.doc !== prev.doc) {
        // an edit makes the cached frames it can change stale (saving a thumbnail doesn't)
        invalidateEdit(prev.doc, state.doc);
        this.checkNeeds();
      }
      if (state.playing !== prev.playing) state.playing ? this.startPlayback() : this.stopPlayback();
      else if (state.playing && state.time !== prev.time && Math.abs(state.time - this.lastSetTime) > 1e-6) {
        // a seek while playing (click / scrub on the timeline): move the clock there right away,
        // so the playback loop doesn't pull the playhead back before the sound restarts
        this.audio.hold(state.time);
        this.frames.jumped();
        this.lastSetTime = state.time;
        this.restartAudioSoon(0);
        this.invalidate();
      }
      if (state.prefs.monitorVolume !== prev.prefs.monitorVolume || state.prefs.monitorMuted !== prev.prefs.monitorMuted) this.audio.setMonitor(state.prefs.monitorVolume, state.prefs.monitorMuted);
      // while playing the loop itself decides when a new frame is due
      if (state.prefs.previewFps !== prev.prefs.previewFps) this.rateCap = Infinity;
      if (state.compPath !== prev.compPath || state.prefs.editorMode !== prev.prefs.editorMode || state.prefs.view3d !== prev.prefs.view3d || state.prefs.channel !== prev.prefs.channel || state.prefs.transparencyGrid !== prev.prefs.transparencyGrid) this.invalidate();
      // paused and the playhead moved: a scrub (cached frames show at once while it goes on)
      if (state.time !== prev.time && !state.playing) {
        const now = performance.now();
        // one step (an arrow key, a click) asks for that very frame; a drag moves it again and again
        this.dragging = !prev.playing && now - (this.lastScrub || 0) < 150;
        this.lastScrub = now;
        if (!prev.playing && state.doc === prev.doc && state.compPath === prev.compPath) this.scrubSound();
      }
      if ((state.time !== prev.time && !state.playing) || state.prefs.quality !== prev.prefs.quality || state.prefs.pausedQuality !== prev.prefs.pausedQuality || state.prefs.hqPlayback !== prev.prefs.hqPlayback || state.prefs.proxies !== prev.prefs.proxies || state.prefs.previewFps !== prev.prefs.previewFps) this.invalidate();
    });
    // entering / leaving full screen, or moving the window to a screen with another pixel density:
    // the canvas has to be rendered (and the video decoded) at the new size
    this.onScreenChange = () => {
      this.frames.refreshSizes();
      this.invalidate();
    };
    // back from another app or tab: phones may have emptied the canvas meanwhile
    this.onBack = () => !document.hidden && this.invalidate();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onBack);
      window.addEventListener('pageshow', this.onBack);
      document.addEventListener('fullscreenchange', this.onScreenChange);
      document.addEventListener('webkitfullscreenchange', this.onScreenChange);
      this.watchDpr();
    }
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.refineTimer);
    clearTimeout(this.prepareTimer);
    this.guard.destroy();
    this.unsub?.();
    clearTimeout(this.needsTimer);
    this.off3d?.();
    this.offTools?.();
    clearTimeout(this.scrubTimer);
    this.offPerf?.();
    this.offAi?.();
    this.offSound?.();
    this.offArrived?.();
    this.audio.stop();
    for (const c of this.sides || []) c?.dispose?.();
    this.frames.destroy();
    this.dprQuery?.removeEventListener?.('change', this.onDpr);
    this.detach?.();
    clearTimeout(this.retryTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onBack);
      window.removeEventListener('pageshow', this.onBack);
      document.removeEventListener('fullscreenchange', this.onScreenChange);
      document.removeEventListener('webkitfullscreenchange', this.onScreenChange);
    }
    if (current === this) current = null;
  }

  /** Draw on this canvas from now on (the first one, or a fresh one after the browser took the old one away). */
  attach(canvas) {
    if (!canvas || canvas === this.canvas) return;
    this.detach?.();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    let timer = 0;
    // (the browser gives it back by itself most of the time)
    const lost = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.replaceCanvas(), 1200);
    };
    const back = () => {
      clearTimeout(timer);
      this.invalidate();
    };
    canvas.addEventListener('contextlost', lost);
    canvas.addEventListener('contextrestored', back);
    this.detach = () => {
      clearTimeout(timer);
      canvas.removeEventListener('contextlost', lost);
      canvas.removeEventListener('contextrestored', back);
    };
    this.invalidate();
  }

  /** The canvas is dead: ask the viewer for a new one. Again and again would help nobody: then say so. */
  replaceCanvas() {
    const now = performance.now();
    const often = now - (this.replacedAt ?? -1e6) < 10_000;
    this.replacedAt = now;
    if (often) return usePreviewCanvas.setState({ trouble: true });
    usePreviewCanvas.setState((s) => ({ key: s.key + 1 }));
  }

  /** "Reload preview": a new canvas and new GPU processors. */
  reload() {
    this.fails = 0;
    this.replacedAt = undefined;
    this.compositor.dispose();
    this.frames.jumped();
    usePreviewCanvas.setState((s) => ({ key: s.key + 1, trouble: false }));
  }

  /** The canvas gets its size. That empties it, so the last picture goes back on until the next is drawn. */
  resizeCanvas(width, height) {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.keep(true);
    this.canvas.width = width;
    this.canvas.height = height;
    this.showKept();
  }

  /** Hold on to the picture that is up (while playing once a second is enough). */
  keep(now = false) {
    const { width, height } = this.canvas;
    const at = performance.now();
    if (!this.good || !width || !height || (!now && at - (this.keptAt || 0) < 1000)) return;
    this.keptAt = at;
    const k = Math.min(1, KEPT_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
    const c = (this.kept ||= document.createElement('canvas'));
    if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
    const cx = c.getContext('2d');
    if (!cx) return;
    cx.globalCompositeOperation = 'copy';
    cx.drawImage(this.canvas, 0, 0, w, h);
  }

  showKept() {
    if (!this.kept?.width || !this.ctx) return;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'copy';
    this.ctx.drawImage(this.kept, 0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
  }

  /** A frame could not be drawn: the last good picture stays up, and it is tried again. */
  failed() {
    this.good = false;
    this.showKept();
    this.fails = (this.fails || 0) + 1;
    if (this.fails > 4) return usePreviewCanvas.setState({ trouble: true });
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.invalidate(), 200 * this.fails);
  }

  /** Phones: is what was drawn really on the canvas? One the system took away accepts everything and stays empty. */
  alive() {
    const at = performance.now();
    if (at - (this.checkedAt || 0) < 1500) return true;
    this.checkedAt = at;
    try {
      const c = (this.probe ||= Object.assign(document.createElement('canvas'), { width: 2, height: 2 }));
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.globalCompositeOperation = 'copy';
      cx.drawImage(this.canvas, 0, 0, 2, 2);
      const d = cx.getImageData(0, 0, 2, 2).data;
      return d[3] + d[7] + d[11] + d[15] > 0;
    } catch {
      return true;
    }
  }

  onDoc(doc, prev) {
    if (!doc) return;
    const open = useStudio.getState().doc?.id;
    if (open !== this.keptOf) {
      this.keptOf = open; // another project: its last picture has no place here
      this.good = false;
      if (this.kept) this.kept.width = 0;
    }
    this.guard.setDoc(useStudio.getState().doc?.id);
    if (prev) this.lastEdit = performance.now();
    ensureAssets(doc, () => this.invalidate());
    const fontsKey = JSON.stringify(doc.fonts || []);
    if (fontsKey !== this.fontsKey) {
      this.fontsKey = fontsKey;
      registerFonts(doc.fonts).then(() => this.invalidate());
    }
    // a fader or pan moved: the live mix follows at once, no restart (and no frame to redraw)
    if (prev && mixOnlyChange(prev, doc)) return this.audio.applyMix(doc);
    this.frames.jumped();
    if (prev && useStudio.getState().playing) this.restartAudioSoon(150);
    this.invalidate();
  }

  /** Hear the sound under the playhead while it is dragged or stepped. */
  scrubSound() {
    const { prefs } = useStudio.getState();
    // (pausing puts the playhead on its frame: that is no scrub)
    if (!prefs.scrubAudio || perfProfile().mobile || performance.now() - (this.stoppedAt || 0) < 150) return;
    const { doc, time } = useOpenStudio.getState();
    if (doc) this.audio.scrub(doc, time);
  }

  /** Re-schedule audio from the current playhead (after edits or seeks while playing). */
  restartAudioSoon(delay) {
    clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      const { doc, time, playing } = useOpenStudio.getState();
      if (playing && doc) this.audio.play(doc, time, projectDuration(doc) + 1);
    }, delay);
  }

  invalidate() {
    this.dirty = true;
  }

  /** devicePixelRatio changes (browser zoom, another monitor): a media query for the current one fires once. */
  watchDpr() {
    if (typeof matchMedia === 'undefined') return;
    this.dprQuery?.removeEventListener?.('change', this.onDpr);
    this.onDpr = () => {
      this.onScreenChange();
      this.watchDpr();
    };
    this.dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprQuery.addEventListener?.('change', this.onDpr);
  }

  /**
   * Whether the preview should be as sharp as the screen allows right now: always paused at Full
   * paused resolution, and while playing at Full playback resolution or with High quality playback.
   */
  sharp(playing) {
    const { prefs } = useStudio.getState();
    if (!playing) return (prefs.pausedQuality ?? 1) >= 1;
    return prefs.quality === 1 || !!prefs.hqPlayback;
  }

  /** Effects only WebGPU draws in the project: let the device take any adapter (after edits settle). */
  checkNeeds() {
    clearTimeout(this.needsTimer);
    this.needsTimer = setTimeout(() => needWebGPU(webgpuOnlyEffects(useStudio.getState().doc).length > 0), 400);
  }

  /** The frame on screen from another side of the 3D scene, into a pane's canvas: { layout, marks } to pick from, or null. */
  renderSide(canvas, index, view) {
    const { doc, time, playing } = useOpenStudio.getState();
    if (!canvas?.width || !doc) return null;
    const fps = doc.settings.fps || 30, t = playing ? time : Math.floor(time * fps + 1e-6) / fps;
    const c = ((this.sides ||= [])[index] ||= new Compositor({ fx: getFx(), fxFactory: getFx, frames: this.frames, luts: (id, d) => d.luts?.find((l) => l.id === id) || null }));
    try {
      const ctx = canvas.getContext('2d');
      const layout = c.render(ctx, doc, t, canvas.width, canvas.height, { preview: true, playing, smoothing: 'medium', noCaptions: true, view3d: view, lite: true });
      if (c.pending.length) Promise.race(c.pending).then(() => this.invalidate());
      return { layout: layout.filter((e) => e.three), marks: view.kind === 'active' ? [] : c.r3ds?.[0]?.marks || [] };
    } catch (e) {
      console.error('[studio] side view failed', e);
      return null;
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setView(width, height) {
    if (this.view?.width === width && this.view?.height === height) return;
    this.view = { width, height };
    // decoders made for a smaller view are rebuilt once the size settles
    this.frames.refreshSizes();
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
   * the resolution while playing. `most`: an upper limit to that factor (phones, heavy effects).
   */
  renderSize(playing, most = 1) {
    const { doc } = useStudio.getState();
    const full = frameSize(doc.settings);
    const prof = perfProfile();
    const sharp = this.sharp(playing);
    // sharp: every device pixel the frame covers (up to 3x); otherwise the tier's cap
    const rawDpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const dpr = Math.min(rawDpr, sharp ? 3 : prof.dprCap);
    // an open pre-comp smaller than the canvas (layer bounds): the viewer shows only its area, blown
    // up to fit. The frame is still drawn whole, so it may go past the project size for that area to
    // get as many pixels as it covers on screen, instead of a few hundred stretched pixels (blurry).
    const win = this.openWindow();
    const side = win ? Math.max(win.w, win.h) : 1;
    const top = win ? 1 / side : 1;
    let shown = this.view ? Math.min(top, (this.view.width * dpr) / full.width, (this.view.height * dpr) / full.height) : Math.min(1, 1920 / Math.max(full.width, full.height));
    // while playing on Auto, never more pixels than this device's tier handles smoothly (in the
    // area shown: a pre-comp's window is what costs the eye, the rest is drawn and thrown away)
    if (playing && !sharp) shown = Math.min(shown, prof.previewMax / (Math.max(full.width, full.height) * side));
    // never past what this GPU can hold as one texture (a large custom canvas, zoomed in)
    shown = Math.min(shown, (prof.gpu?.maxTexture || 4096) / Math.max(full.width, full.height));
    // nor more than the memory a frame (and each of its effect layers) can take: past the project
    // size, at most a 4K frame's pixels on computers (each effect layer is that big too), the
    // project size on phones
    if (shown > 1) shown = Math.max(1, Math.min(shown, prof.mobile ? 1 : Math.sqrt((3840 * 2160) / (full.width * full.height))));
    const paused = useStudio.getState().prefs.pausedQuality ?? 1;
    const own = playing ? this.playbackScale() : Math.min(1, paused);
    const k = shown * Math.min(own, most);
    return { width: Math.max(2, Math.round(full.width * k)), height: Math.max(2, Math.round(full.height * k)), full, own };
  }

  /** The open composition's window on the canvas (fractions), when it is smaller than the canvas. */
  openWindow() {
    const s = useStudio.getState();
    if (!s.compPath?.length || !s.doc) return null;
    return compFrame(compAt(s.doc, s.compPath).holder);
  }

  /** The size of the frame currently on the canvas (the layout is in these pixels). */
  size() {
    const { doc } = useStudio.getState();
    return { width: this.canvas.width, height: this.canvas.height, full: frameSize(doc.settings) };
  }

  /**
   * How many times a second the preview redraws while playing.
   *  'auto'     'smooth' on computers, 'project' on phones (half the decoding, drawing and timeline
   *             scrolling of 60 fps, and less heat)
   *  'smooth'   every screen refresh (60 / 90 / 120 / 144 Hz), so 60 fps footage, transitions and
   *             text animations move as smoothly as the screen allows
   *  60         at most 60
   *  'project'  the project's frame rate (what the export renders; lightest)
   * Never below the project's frame rate, and lowered automatically if the device can't keep up.
   */
  drawRate(doc) {
    const projectFps = doc?.settings.fps || 30;
    const chosen = useStudio.getState().prefs.previewFps ?? 'auto';
    const pref = chosen === 'auto' ? (perfProfile().mobile ? 'project' : 'smooth') : chosen;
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
   * (Draw time is CPU-side; skipped frames also catch a GPU that can't keep up.)
   * One hitch (a cut opening a file) is not a slow device: skipped frames only count when they go
   * on for two windows. And when a lower resolution doesn't stop them, the cause is elsewhere
   * (decoding, the page): the sharper picture comes back instead of a blurry one that still skips.
   */
  adapt(ms, dropped) {
    const { prefs, doc } = useStudio.getState();
    const q = prefs.quality;
    const autoRes = q === 'auto' || !q;
    const st = this.stats;
    st.n++;
    st.cost += ms;
    st.dropped += Math.min(dropped, 3);
    if (st.n < 30) return;
    const projectFps = doc?.settings.fps || 30;
    const rate = this.drawRate(doc);
    // leave most of the frame for decoding, audio and the editor's own UI
    const budget = (1000 / rate) * 0.65;
    const avg = st.cost / st.n;
    const dropRate = st.dropped / (st.n + st.dropped);
    const steps = SCALE_STEPS.filter((v) => v >= perfProfile().minScale - 1e-6);
    let i = steps.reduce((best, v, k) => (Math.abs(v - this.autoScale) < Math.abs(steps[best] - this.autoScale) ? k : best), 0);
    const skipping = dropRate > 0.12;
    st.bad = skipping ? (st.bad || 0) + 1 : 0;
    const now = performance.now();
    const slow = avg > budget;
    // the decoder is behind (see PreviewFrames.watchDecoder): fewer redraws leave it more room
    const struggling = slow || st.bad >= 2 || this.frames.late;
    if (!slow && st.bad >= 2) this.frames.blameOriginals();
    if (st.tried && !slow) {
      // the last step down was for skipped frames: did it help?
      if (dropRate > st.tried.rate * 0.75) {
        i = Math.max(0, i - 1);
        st.noStep = now + 15000;
      }
      st.tried = null;
    } else if (struggling) {
      st.good = 0;
      st.tried = null;
      if (rate > projectFps + 1) {
        // fewer frames first: 144 -> 60 -> the project's rate
        this.rateCap = rate > 61 ? 60 : projectFps;
        this.invalidate();
      } else if (autoRes && i < steps.length - 1 && (slow || (st.bad >= 2 && now > (st.noStep || 0)))) {
        i++;
        if (!slow) st.tried = { rate: dropRate };
      }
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
      proxy: this.frames.showingProxy(),
    };
  }

  async startPlayback() {
    const { doc, time } = useOpenStudio.getState();
    if (!doc) return;
    const end = projectDuration(doc);
    if (time >= end - 0.02) useStudio.getState().setTime(0);
    await this.audio.play(doc, useStudio.getState().time, end + 1);
  }

  stopPlayback() {
    this.stoppedAt = performance.now();
    clearTimeout(this.restartTimer);
    this.stats.n = this.stats.cost = this.stats.dropped = this.stats.bad = 0;
    this.stats.tried = null;
    this.lastFrameIdx = -1;
    this.audio.stop();
    this.frames.pauseAll();
    if (!this.ended) this.settle();
    this.invalidate();
  }

  /** Stopped: the playhead goes to the frame on screen, so the sharp picture that follows is the same one. */
  settle() {
    const { doc, time } = useOpenStudio.getState();
    if (!doc) return;
    const fps = doc.settings.fps || 30;
    const here = Math.floor(time * fps + 1e-6);
    // (a cached frame on screen is the playhead's own)
    const i = this.fromCache ? here : this.frames.frameUp(time, fps);
    if (i !== here || useStudio.getState().prefs.ctiSnap) {
      const scrub = this.lastScrub;
      useStudio.getState().setTime(i / fps);
      this.lastScrub = scrub; // nobody moved it: the exact frame can come right away
    }
    const root = useStudio.getState();
    this.held = { doc: root.doc, path: root.compPath, time: root.time, at: performance.now() };
  }

  loop(ts) {
    this.raf = requestAnimationFrame(this.loop);
    if (this.lastRaf) this.measureHz(ts - this.lastRaf);
    this.lastRaf = ts;
    const state = useOpenStudio.getState();
    const { doc, playing, prefs } = state;
    if (!doc) return;
    let due = false; // playing: a new frame is due on this tick
    if (playing) {
      const range = workRange(state);
      const from = range ? range.start : 0;
      const end = range ? Math.min(range.end, projectDuration(doc)) : projectDuration(doc);
      let t = this.audio.now();
      if (t >= end) {
        if (prefs.loop && end > from) {
          this.lastSetTime = from;
          this.frames.jumped();
          state.setTime(from);
          this.audio.play(doc, from, end + 1);
          t = from;
        } else {
          this.lastSetTime = end;
          state.setTime(end);
          this.ended = true; // (stays at the end)
          state.setPlaying(false);
          this.ended = false;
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
        this.dirty = due = true;
      } else if (fi !== this.lastFrameIdx) {
        this.pendingDrop = this.lastFrameIdx >= 0 && !stalled && fi > this.lastFrameIdx + 1 ? fi - this.lastFrameIdx - 1 : 0;
        this.lastFrameIdx = fi;
        this.dirty = due = true;
      }
      // the sound is about to start: let the videos set off with it
      const going = this.audio.running(this.frames.startMs / 1000);
      if (going && !this.going) this.dirty = true;
      this.going = going;
      // the playhead, timecode and timeline follow the store's time: only move them when a new frame
      // is shown (every update costs work all over the editor)
      if (this.dirty) {
        this.lastSetTime = t;
        state.setTime(t);
      }
    } else this.lastTick = 0;
    if (!this.dirty) return;
    // the GPU is still on the last frame: sending more would pile up and freeze the phone. Whatever
    // is newest when it is done gets drawn
    if (this.guard.busy) {
      if (due) this.heldFrames = (this.heldFrames || 0) + 1;
      return;
    }
    this.dirty = false;
    if (playing && this.heldFrames) this.pendingDrop = (this.pendingDrop || 0) + this.heldFrames - (due ? 0 : 1);
    this.heldFrames = 0;
    this.draw();
  }

  /**
   * Try something on the preview without changing the project (the effects library's hover):
   * `fn(doc)` returns the document to draw instead. null ends it.
   */
  setTrial(fn) {
    if (this.trial === fn) return;
    this.trial = fn || null;
    this.invalidate();
  }

  draw() {
    const state = useOpenStudio.getState();
    const { playing, prefs } = state;
    // inside a pre-comp: the viewer shows that composition, at its own time
    let { doc, time } = state;
    const nested = doc !== useStudio.getState().doc;
    // a trial (hovering an effect): drawn live, never from the cache
    const trial = !!this.trial;
    if (trial) doc = this.trial(doc);
    const alone = state.layerView && doc.clips.some((c) => c.id === state.layerView.clipId) ? state.layerView : null;
    if (alone) doc = layerDoc(doc, alone);
    // paused, show exactly the frame the playhead is on (the one the timecode names and the
    // export renders), not a point somewhere inside it
    const fps = doc.settings.fps || 30;
    const t = playing ? time : Math.floor(time * fps + 1e-6) / fps;
    // phones: the size this frame's effects allow (null: a light frame, or a computer)
    const size = this.renderSize(playing);
    const noFx = this.guard.effectsOff;
    const moving = !playing && performance.now() - Math.max(this.lastScrub || 0, this.lastEdit || 0) < 220;
    const mode = playing ? 'play' : moving ? 'drag' : 'still';
    const plan = noFx ? null : this.guard.plan(doc, t, mode, (size.width * size.height) / (size.own * size.own) / 1e6, size.own, 1000 / this.drawRate(doc));
    const { width, height } = plan ? this.renderSize(playing, plan.level.canvas) : size;
    // just paused: the picture on the canvas stays exactly as it is until its sharp version is there
    const root = useStudio.getState();
    const held = this.held && !playing && !trial && this.held.doc === root.doc && this.held.path === root.compPath && this.held.time === root.time && performance.now() - this.held.at < 3000;
    if (!held) this.held = null;
    const fit = () => this.resizeCanvas(width, height);
    if (!held) fit();
    // decode at the size shown (Full / paused: no tier cap, so full screen on a big monitor is sharp)
    const sharp = this.sharp(playing);
    this.frames.maxSide = Math.max(640, Math.min(sharp ? 3840 : perfProfile().previewMax, Math.max(size.width, size.height)));
    // paused at Full: exact frames come from the original files, not the proxies
    // (while scrubbing the proxy answers faster; the original follows once the playhead rests)
    const scrubbing = !playing && performance.now() - (this.lastScrub || 0) < 220;
    this.frames.scrubbing = scrubbing;
    this.frames.loose = scrubbing && !!this.dragging;
    this.frames.originalsWhenPaused = (prefs.pausedQuality ?? 1) >= 1 && !scrubbing;
    // (so is a lighter frame drawn while something moves)
    if (scrubbing || (plan && moving)) {
      clearTimeout(this.refineTimer);
      this.refineTimer = setTimeout(() => this.invalidate(), 240);
    }
    // preview cache: a frame rendered ahead of time (the project view only); no decoding needed.
    // Playing: whenever there is one. Paused: while scrubbing, if it is sharp enough; once the
    // playhead settles the frame is drawn live again (full quality, and the handles' layout)
    let cached = nested || trial || alone ? null : cachedFrame(state.doc, Math.floor(t * fps + 1e-6));
    const ready = cached;
    if (cached && !playing) {
      if (!scrubbing || cached.width < width * 0.7) cached = null;
    }
    // playing sharp: a cached frame only when it is (almost) as big as the canvas
    else if (cached && sharp && cached.width < width * 0.95) cached = null;
    const t0 = performance.now();
    if (!cached) this.frames.sync(doc, t, playing, prefs.proxies, this.audio.running(this.frames.startMs / 1000));
    if (held) {
      if (this.frames.settling()) return this.invalidate();
      this.held = null;
      fit();
    }
    if (cached) {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.drawImage(cached, 0, 0, width, height);
      this.ctx.restore();
      this.layoutSize = { w: width, h: height };
      this.fromCache = true;
      this.settleFrom = 0;
      return;
    }
    // stopped after playing from the cache: the videos stood still meanwhile and hold an old picture.
    // The cached frame (this very one) stays up until the exact frames are there (stopping also snaps
    // the playhead to a frame, which looks like a scrub)
    if (this.fromCache && ready && !playing && this.frames.settling()) {
      this.settleFrom ||= t0;
      if (t0 - this.settleFrom < 3000) {
        this.ctx.save();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.drawImage(ready, 0, 0, width, height);
        this.ctx.restore();
        this.layoutSize = { w: width, h: height };
        return this.invalidate();
      }
    }
    this.fromCache = false;
    this.settleFrom = 0;
    // a clip that has no picture yet (dragged onto it, or an edit just put it here): leave the last
    // frame up rather than flash black
    if (!playing && this.frames.waiting()) {
      this.waitFrom ||= t0;
      if (t0 - this.waitFrom < (scrubbing ? 250 : 1500)) return this.invalidate();
    } else this.waitFrom = 0;
    let drawn = false;
    const g0 = plan ? this.guard.begin() : 0;
    const gfx = this.guard.on ? gfxEngine() : null;
    if (gfx) gfx.waiting = false;
    if (playing) this.frames.noteDrawn();
    try {
      // full-quality scaling unless the device is already on reduced resolution, or is a phone
      // (moving frames on a small screen look the same; paused ones stay at full quality)
      const prof = perfProfile();
      const smoothing = !playing || sharp || (this.playbackScale() >= 0.75 && prof.tier !== 'low' && !prof.mobile) ? 'high' : 'medium';
      // moving: only the region of interest is drawn. A still frame is whole (thumbnails read it)
      const roi = playing || scrubbing ? useViewerTools.getState().roi : null;
      if (roi) {
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.rect(Math.floor(roi.x * width), Math.floor(roi.y * height), Math.ceil(roi.w * width) + 1, Math.ceil(roi.h * height) + 1);
        this.ctx.clip();
      }
      try {
        this.layout = this.compositor.render(this.ctx, doc, t, width, height, { preview: true, playing, smoothing, noCaptions: nested || !!alone, view3d: prefs.editorMode === 'advanced' ? prefs.view3d : null, transparent: !!prefs.transparencyGrid,
          ...(this.guard.on && { noFx, lazy: true, fxScale: plan?.level.fx, lite: !!plan?.lite }) });
      } finally {
        if (roi) this.ctx.restore();
      }
      // frames around this one are being read (effects that compare moments): draw again when they are here
      if (this.compositor.pending.length) Promise.race(this.compositor.pending).then(() => this.invalidate());
      if (prefs.channel && prefs.channel !== 'rgb') this.showChannel(prefs.channel, width, height);
      if (nested) for (const e of this.layout) e.nested = true;
      // how long a full preview frame takes on this device: decides if the timeline is "heavy"
      if (!playing && !nested && !trial && !alone) reportRenderCost(performance.now() - t0);
      drawn = true;
    } catch (e) {
      console.error('[studio] render failed', e);
    }
    if (!drawn) this.failed();
    else if (this.guard.on && !playing && !scrubbing && !prefs.transparencyGrid && !this.alive()) {
      this.good = false;
      this.replaceCanvas();
    } else {
      this.good = true;
      this.fails = 0;
      if (usePreviewCanvas.getState().trouble) usePreviewCanvas.setState({ trouble: false });
      if (!trial) this.keep();
    }
    this.frames.noting = false;
    if (plan) this.guard.end(g0, plan, [this.compositor.fx, gfx], this.canvas);
    if (this.guard.on) {
      // an effect used for the first time shows as soon as its shaders are built
      this.guard.preparing(gfx?.waiting);
      clearTimeout(this.prepareTimer);
      if (gfx?.waiting) this.prepareTimer = setTimeout(() => this.invalidate(), 60);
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

  /** Channel view: one channel of the frame as greys (Alpha: white = opaque). */
  showChannel(ch, w, h) {
    const f = channelFilter(ch);
    this.chScratch ||= document.createElement('canvas');
    const c = this.chScratch;
    if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
    const cx = c.getContext('2d');
    cx.clearRect(0, 0, w, h);
    cx.drawImage(this.canvas, 0, 0);
    if (f) {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.globalCompositeOperation = 'copy';
      this.ctx.filter = f;
      this.ctx.drawImage(c, 0, 0);
      this.ctx.restore();
      return;
    }
    const img = cx.getImageData(0, 0, w, h);
    const d = img.data, k = { r: 0, g: 1, b: 2, alpha: 3 }[ch];
    for (let i = 0; i < d.length; i += 4) (d[i] = d[i + 1] = d[i + 2] = d[i + k]), (d[i + 3] = 255);
    this.ctx.putImageData(img, 0, 0);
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
