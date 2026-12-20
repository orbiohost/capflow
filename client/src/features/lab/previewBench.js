/**
 * The editor's real preview player on fixed test projects, so a phone can be compared before and
 * after a change. Each scene plays twice: with the settings the editor used before phones got their
 * own budget (original files, screen rate, full start resolution), and with today's.
 *
 *   fps        preview frames drawn a second (target: what the settings ask for)
 *   gapP95     95% of frames came at most this long after the one before
 *   late       share of frames that came more than half a frame late
 *   drawAvg    main-thread time to draw one frame (the GPU's own time is not in it)
 *   blockedP95 how long a touch would have waited for the page, 95th percentile
 *   picture    new video pictures shown a second, all clips together
 *
 * Then the playhead is dragged over one clip, from the original file and from its light copy:
 *
 *   pictures   new pictures shown a second while dragging
 *   freeze     the longest time one picture stayed up
 *   settle     how long after letting go the exact frame was there (median of a few stops)
 *
 * And heavy effects get a slider dragged while paused, without and with the phone guard (gpuGuard.js):
 *
 *   updates    frames the GPU finished a second while dragging
 *   freeze     the longest time the page could not draw anything (a frozen screen)
 *   behind     how long after the last movement the GPU was done with everything it was sent
 *
 * Nothing is saved: preferences are changed in memory only, and the test clip is deleted at the end.
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, getFirstEncodableVideoCodec } from 'mediabunny';
import { db } from '@/features/studio/db';
import { DEFAULT_COLOR, makeClip, newProject } from '@/features/studio/model';
import { importFile, invalidateMedia, makeProxy } from '@/features/studio/media';
import { Player } from '@/features/studio/engine/player';
import { describePerf, perfProfile } from '@/features/studio/engine/perf';
import { useStudio } from '@/features/studio/store';
import { makeEffect } from '@/features/studio/engine/gfx/effects';
import { gfxEngine } from '@/features/studio/engine/gfx/engine';

const FPS = 30;
const CLIP_SECONDS = 8;
const PLAY_SECONDS = 6; // measured, after a one second run-up
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (v, d = 1) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const percentile = (list, p) => {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

/** A 1080x1920 clip with moving detail, made on the device: every phone then plays the same picture. */
export async function makeTestClip(onProgress) {
  const W = 1080, H = 1920;
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { width: W, height: H });
  if (!codec) throw new Error('This browser can’t make the test clip. Choose a video file instead.');
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  // a fixed speckle, moved around: like camera footage it never compresses to nothing
  const tile = Object.assign(document.createElement('canvas'), { width: 270, height: 480 });
  const tctx = tile.getContext('2d');
  const img = tctx.createImageData(270, 480);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = seed % 256;
    img.data.set([v, (v * 3) % 256, 255 - v, 255], i);
  }
  tctx.putImageData(img, 0, 0);

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  // 2 s between key frames and 12 Mbit/s, about what a phone camera records
  const source = new CanvasSource(canvas, { codec, bitrate: 12_000_000, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const total = CLIP_SECONDS * FPS;
  for (let i = 0; i < total; i++) {
    const t = i / FPS;
    ctx.fillStyle = `hsl(${(t * 40) % 360} 60% 45%)`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.35;
    ctx.drawImage(tile, -100 + Math.sin(t) * 90, -100 + Math.cos(t * 0.7) * 90, W + 200, H + 200);
    ctx.globalAlpha = 1;
    for (let k = 0; k < 6; k++) {
      ctx.fillStyle = `hsl(${k * 60} 90% 60%)`;
      ctx.beginPath();
      ctx.arc(W / 2 + Math.cos(t * (1 + k * 0.2) + k) * 380, H / 2 + Math.sin(t * 1.3 + k) * 700, 90, 0, Math.PI * 2);
      ctx.fill();
    }
    await source.add(t, 1 / FPS);
    if (i % 5 === 0) onProgress?.(i / total);
  }
  await output.finalize();
  return new File([output.target.buffer], 'test-clip.mp4', { type: 'video/mp4' });
}

// ---- the test projects ------------------------------------------------------------------------

const graded = () => ({ ...structuredClone(DEFAULT_COLOR), contrast: 25, saturation: 30, temperature: 12 });
const fx = (type, intensity) => [{ id: `e_${type}`, type, intensity, params: {} }];

export const SCENES = [
  ['one', 'One clip', () => [{ track: 2 }]],
  ['color', 'Clip with colour', () => [{ track: 2, color: graded() }]],
  ['effects', 'Colour + blur + glow', () => [{ track: 2, color: graded(), effects: [...fx('blur', 0.3), ...fx('glow', 0.5)] }]],
  ['layers', 'Three video layers', () => [
    { track: 2 },
    { track: 1, transform: { scale: 0.5, x: -0.2, y: -0.2 }, in: 1, color: graded() },
    { track: 0, transform: { scale: 0.4, x: 0.25, y: 0.25 }, in: 2 },
  ]],
  ['reel', 'Cut, transition and text', () => [
    { track: 2, duration: 3.5 },
    { track: 2, start: 3.5, duration: 3.5, transitionIn: { type: 'dissolve', duration: 1 } },
    { track: 0, kind: 'text', text: { content: 'Preview speed test', size: 90 }, effects: [] },
  ]],
];

function buildDoc(media, scene) {
  const doc = newProject({ name: 'Preview test', aspect: '9:16', fps: FPS });
  doc.settings.magnetic = false;
  doc.media = [media];
  const span = Math.min(PLAY_SECONDS + 1.5, media.duration);
  doc.clips = scene().map(({ track, kind = 'video', transform, ...rest }) => {
    const c = makeClip(kind, { duration: span - (rest.in || 0), ...rest, trackId: doc.tracks[track].id });
    if (kind === 'video') c.mediaId = media.id;
    if (transform) Object.assign(c.transform, transform);
    return c;
  });
  return doc;
}

// ---- measuring --------------------------------------------------------------------------------

const pictures = (player) => {
  let n = 0;
  for (const e of player.frames.els.values()) {
    const q = e.el.getVideoPlaybackQuality?.();
    if (q) n += q.totalVideoFrames - q.droppedVideoFrames;
  }
  return n;
};

/** Play the loaded project and time every preview frame. */
async function playAndMeasure(player) {
  const S = useStudio.getState;
  const draws = [];
  const costs = [];
  const waits = [];
  let measuring = false;
  const draw = player.draw;
  player.draw = function () {
    const t0 = performance.now();
    draw.call(this);
    if (!measuring) return;
    draws.push(t0);
    costs.push(performance.now() - t0);
  };
  // a message to ourselves waits in line like a touch does
  const ch = new MessageChannel();
  let sent = 0;
  ch.port1.onmessage = () => measuring && waits.push(performance.now() - sent);
  const ping = setInterval(() => {
    sent = performance.now();
    ch.port2.postMessage(0);
  }, 37);
  // (a timer that fires late was itself waiting for the page)
  let due = performance.now() + 50;
  const timer = setInterval(() => {
    const now = performance.now();
    if (measuring) waits.push(Math.max(0, now - due));
    due = now + 50;
  }, 50);

  try {
    S().setTime(0);
    S().setPlaying(true);
    const t0 = performance.now();
    while (S().time < 1) {
      if (performance.now() - t0 > 12000) throw new Error('Playback did not start');
      await sleep(30);
    }
    const p0 = pictures(player);
    const from = S().time;
    const w0 = performance.now();
    measuring = true;
    while (S().playing && performance.now() - w0 < (PLAY_SECONDS - 1) * 1000) await sleep(50);
    measuring = false;
    const secs = (performance.now() - w0) / 1000;
    const st = player.perfStatus();
    const target = player.drawRate(S().doc);
    const gaps = draws.slice(1).map((t, i) => t - draws[i]);
    return {
      fps: round(draws.length / secs),
      target: round(target, 0),
      gapP95: round(percentile(gaps, 95), 0),
      late: round((100 * gaps.filter((g) => g > 1500 / target).length) / Math.max(1, gaps.length), 0),
      drawAvg: round(mean(costs)),
      drawP95: round(percentile(costs, 95)),
      blockedP95: round(percentile(waits, 95), 0),
      picture: round((pictures(player) - p0) / secs),
      speed: round((S().time - from) / secs, 2),
      size: `${st.width}x${st.height}`,
      gpu: player.guard.on && player.guard.lastMs ? round(player.guard.lastMs, 0) : undefined,
    };
  } finally {
    measuring = false;
    clearInterval(ping);
    clearInterval(timer);
    ch.port1.close();
    delete player.draw;
    S().setPlaying(false);
  }
}

export const DRAGS = [
  ['drag-slow', 'Dragging slowly', 1],
  ['drag-fast', 'Dragging fast', 4],
];
const DRAG_SECONDS = 4;

const frameLoop = (fn) => new Promise((resolve, reject) => {
  const step = () => {
    try {
      if (fn() === false) return resolve();
      requestAnimationFrame(step);
    } catch (e) {
      reject(e);
    }
  };
  requestAnimationFrame(step);
});

/** Drag the playhead back and forth at `speed` seconds a second, as a finger on the timeline does. */
async function dragAndMeasure(player, media, speed) {
  const S = useStudio.getState;
  const entry = () => [...player.frames.els.values()].find((e) => e.active);
  const from = 0.5, to = Math.min(media.duration - 0.5, CLIP_SECONDS - 0.5);
  const at = (secs) => {
    const span = to - from;
    const d = (secs * speed) % (2 * span);
    return from + (d < span ? d : 2 * span - d);
  };
  S().setTime(from);
  await sleep(1200);
  let last = entry()?.still, shownAt = performance.now(), count = 0, freeze = 0, frames = 0;
  const t0 = performance.now();
  await frameLoop(() => {
    const now = performance.now();
    if (now - t0 > DRAG_SECONDS * 1000) return false;
    frames++;
    const still = entry()?.still;
    if (still && still !== last) {
      last = still;
      count++;
      shownAt = now;
    }
    freeze = Math.max(freeze, now - shownAt);
    S().scrubTo(at((now - t0) / 1000));
    return true;
  });
  const secs = (performance.now() - t0) / 1000;
  // let go at a few places: how soon is the right frame there?
  const stops = [];
  for (const spot of [0.3, 0.8, 0.45, 0.7]) {
    const goal = from + (to - from) * spot;
    const start = S().time;
    const d0 = performance.now();
    await frameLoop(() => {
      const k = Math.min(1, (performance.now() - d0) / 250);
      S().scrubTo(start + (goal - start) * k);
      return k < 1;
    });
    const s0 = performance.now();
    await frameLoop(() => {
      const e = entry();
      const right = e && Math.abs(e.stillTime - Math.floor(S().time * FPS + 1e-6) / FPS) < 1e-3;
      return !right && performance.now() - s0 < 4000;
    });
    stops.push(performance.now() - s0);
    await sleep(400);
  }
  return { pictures: round(count / secs), freeze: round(freeze, 0), settle: round(percentile(stops, 50), 0), screen: round(frames / secs, 0) };
}

// ---- heavy effects ----------------------------------------------------------------------------

const stack = (...types) => types.map((type) => makeEffect(type));
/** [id, name, effects, the parameter of the first one that is dragged, from, to] */
export const HEAVY = [
  ['fx-blur', 'Effects: one blur', () => stack('gaussianBlur'), 'blurriness', 10, 80],
  ['fx-stack', 'Effects: glow, lens blur and shadow', () => stack('glow', 'lensBlur', 'dropShadow'), 'radius', 20, 120],
  ['fx-matte', 'Effects: choker, outline and refine edge', () => stack('simpleChoker', 'stroke', 'refineEdge'), 'choke', 1, 20],
];
const SLIDER_SECONDS = 4;

/** Drag an effect's slider while paused, as a finger in Effect Controls does. */
async function sliderAndMeasure(player, key, lo, hi) {
  const S = useStudio.getState;
  S().setTime(1);
  // the effect's shaders are built and the first frame is there
  await sleep(1500);
  // every frame the player sends gets a fence, in the order they were sent
  const sent = [];
  let finished = 0;
  const draw = player.draw;
  player.draw = function () {
    draw.call(this);
    const gl = gfxEngine()?.gl;
    if (gl) {
      sent.push({ gl, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) });
      gl.flush();
    }
  };
  const collect = () => {
    while (sent.length && (sent[0].gl.isContextLost() || sent[0].gl.getSyncParameter(sent[0].sync, sent[0].gl.SYNC_STATUS) === sent[0].gl.SIGNALED)) {
      const { gl, sync } = sent.shift();
      gl.deleteSync(sync);
      finished++;
    }
  };
  try {
    const t0 = performance.now();
    let last = t0, freeze = 0;
    await frameLoop(() => {
      const now = performance.now();
      freeze = Math.max(freeze, now - last);
      last = now;
      collect();
      const k = (now - t0) / 1000;
      if (k > SLIDER_SECONDS) return false;
      const v = lo + (hi - lo) * (0.5 - 0.5 * Math.cos(k * 3));
      S().commit((d) => {
        d.clips[0].gfx[0].params[key] = v;
      }, 'lab:slider');
      return true;
    });
    const secs = (performance.now() - t0) / 1000;
    const updates = finished / secs;
    const st = player.perfStatus();
    const e0 = performance.now();
    await frameLoop(() => {
      const now = performance.now();
      freeze = Math.max(freeze, now - last);
      last = now;
      collect();
      return sent.length > 0 && now - e0 < 20000;
    });
    return { updates: round(updates), freeze: round(freeze, 0), behind: round(performance.now() - e0, 0), size: `${st.width}x${st.height}` };
  } finally {
    delete player.draw;
  }
}

const WAYS = [
  ['before', 'Before', { proxies: false, previewFps: 'smooth', quality: 'auto' }],
  ['now', 'Now', { proxies: 'auto', previewFps: 'auto', quality: 'auto' }],
];

/**
 * Run every scene both ways on `canvas`. `file`: the user's own clip instead of the made one.
 * Call it from a tap: the sound clock the player runs on may only start from one.
 */
export async function runPreviewBench(canvas, { file = null, onStatus, onResult, signal } = {}) {
  const saved = useStudio.getState().prefs;
  const mobile = perfProfile().mobile;
  let media = null;
  let player = null;
  const stopped = () => signal?.aborted;
  const load = (doc) => useStudio.getState().load(doc);
  load(newProject({ aspect: '9:16', fps: FPS }));
  player = new Player(canvas);
  try {
    // started inside the tap
    player.audio.init().resume?.().catch?.(() => {});
    const clip = file || (await makeTestClip((p) => onStatus?.(`Making the test clip ${Math.round(p * 100)}%`)));
    if (stopped()) return null;
    media = await importFile(clip, '');
    if (media.type !== 'video') throw new Error('Choose a video file');
    // the light copy phones play (computers of this tier play the original)
    const light = mobile && media.width * media.height > perfProfile().proxyPixels;
    if (light) {
      await makeProxy(media.id, (p) => onStatus?.(`Making the light copy ${Math.round(p * 100)}%`));
      media = { ...media, proxy: 'ready' };
    }
    const box = canvas.getBoundingClientRect();
    player.setView(box.width, box.height);
    const results = [];
    // one unmeasured run first: shaders compile and the decoder wakes up
    const runs = [[SCENES[4], WAYS[1], true], ...SCENES.flatMap((s) => WAYS.map((w) => [s, w]))];
    for (const [[id, name, scene], [way, wayName, prefs], warmUp] of runs) {
      if (stopped()) break;
      onStatus?.(warmUp ? 'Warming up' : `${name}: ${wayName.toLowerCase()}`);
      useStudio.setState((s) => ({ prefs: { ...s.prefs, ...prefs, hqPlayback: false, loop: false, editorMode: 'basic' } }));
      player.autoScale = way === 'before' ? { low: 0.5, medium: 0.75 }[perfProfile().tier] ?? 1 : perfProfile().startScale;
      player.rateCap = perfProfile().tier === 'low' ? 0 : Infinity;
      player.guard.on = mobile && way !== 'before';
      player.guard.lastMs = 0;
      load(buildDoc(media, scene));
      await sleep(900); // open the files, draw the first frame
      let r;
      try {
        r = await playAndMeasure(player);
      } catch (e) {
        r = { error: String(e?.message || e) };
      }
      player.guard.on = mobile;
      if (!warmUp && !stopped()) {
        const row = { scene: id, name, way, ...r };
        results.push(row);
        onResult?.(row);
      }
      await sleep(300);
    }
    for (const [id, name, effects, key, lo, hi] of HEAVY) {
      for (const [way, guarded] of [['before', false], ['now', mobile]]) {
        if (stopped()) break;
        onStatus?.(`${name}: ${way}`);
        useStudio.setState((s) => ({ prefs: { ...s.prefs, proxies: 'auto', quality: 'auto', pausedQuality: 1, editorMode: 'basic' } }));
        player.guard.on = guarded;
        load(buildDoc(media, () => [{ track: 2, gfx: effects() }]));
        let r;
        try {
          r = await sliderAndMeasure(player, key, lo, hi);
        } catch (e) {
          r = { error: String(e?.message || e) };
        }
        player.guard.on = mobile;
        if (stopped()) break;
        const row = { scene: id, name, way, ...r };
        results.push(row);
        onResult?.(row);
        await sleep(500);
      }
    }
    if (!stopped()) {
      if (!light) await makeProxy(media.id, (p) => onStatus?.(`Making the light copy ${Math.round(p * 100)}%`));
      for (const [way, wayName, proxy] of [['original', 'the original file', 'none'], ['copy', 'the light copy', 'ready']]) {
        for (const [id, name, speed] of DRAGS) {
          if (stopped()) break;
          onStatus?.(`${name}: ${wayName}`);
          // (Full paused picture off: otherwise the light copy would hand over to the original on every stop)
          useStudio.setState((s) => ({ prefs: { ...s.prefs, proxies: proxy === 'ready', pausedQuality: proxy === 'ready' ? 0.5 : 1 } }));
          load(buildDoc({ ...media, proxy }, SCENES[0][2]));
          await sleep(900);
          let r;
          try {
            r = await dragAndMeasure(player, media, speed);
          } catch (e) {
            r = { error: String(e?.message || e) };
          }
          if (stopped()) break;
          const row = { scene: id, name, way, ...r };
          results.push(row);
          onResult?.(row);
        }
      }
    }
    return { at: new Date().toISOString(), device: describePerf(), mobile, clip: file ? `${media.width}x${media.height} own file` : 'test clip', light, results };
  } finally {
    player.destroy();
    useStudio.getState().unload();
    useStudio.setState({ prefs: saved });
    if (media) {
      await db.forgetMedia([media.id]).catch(() => {});
      invalidateMedia(media.id);
    }
  }
}
