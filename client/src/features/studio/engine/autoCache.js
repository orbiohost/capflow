/*
 * "Cache frames when idle" (After Effects): once the editor has been left alone for a moment —
 * paused, no clicks, keys, scrolling or edits — render frames around the playhead into the
 * preview cache (engine/ramPreview.js) in the background, so playing or scrubbing a heavy
 * timeline is real time. Any input stops it after the frame in progress; it carries on from
 * where it was at the next idle moment (cached frames survive everything but edits to them).
 *
 * In 'auto' mode it only runs when the timeline is too heavy to play in real time (stacked
 * effects, motion blur, masks, 3D, AI cutouts... or frames this device measured as slow).
 */
import { useStudio, workRange } from '../store';
import { frameSize, projectDuration } from '../model';
import { onMediaArrived } from '../media';
import { buildRamPreview, cacheSettings, cancelRamPreview, isAutoBuilding, isBuilding, onRamChange, sameContent, timelineLoad } from './ramPreview';

/** The size frames are cached at for this resolution setting. */
export function cacheSize(player, resolution) {
  const { doc } = useStudio.getState();
  if (resolution === 'auto' || !resolution) return player?.renderSize(false) || null;
  const full = frameSize(doc.settings);
  const k = Number(resolution) || 1;
  return { width: Math.max(2, Math.round(full.width * k)), height: Math.max(2, Math.round(full.height * k)) };
}

/** The stretches to cache, in order: [[from, to], ...] (seconds). */
function rangesFor(state, range) {
  const end = projectDuration(state.doc);
  const wr = workRange(state);
  const a = wr ? wr.start : 0;
  const b = wr ? Math.min(wr.end, end) : end;
  if (!(b > a)) return [];
  if (range === 'region') return [[a, b]];
  const t = Math.max(a, Math.min(b, state.time));
  return [[t, b], [a, t]].filter(([x, y]) => y - x > 1e-3);
}

/**
 * Render (Premiere's "Render In to Out", Enter): cache the work area, or the whole timeline, at the
 * cache resolution, then play it from the start. Pressed again while rendering: stop.
 */
export async function renderTimeline(player, { play = true } = {}) {
  const S = useStudio.getState;
  if (isBuilding() && !isAutoBuilding()) return cancelRamPreview();
  const s = S();
  if (!s.doc || (s.prefs.editorMode === 'advanced' && s.compPath.length)) return s.notify?.('Rendering works on the project composition. Go back to it to render.');
  const [range] = rangesFor(s, 'region');
  if (!range) return s.notify?.('Nothing to render yet: add a clip to the timeline.');
  const size = cacheSize(player, cacheSettings().resolution);
  if (!size) return;
  const doc = s.doc;
  const task = 'render-preview';
  S().setPlaying(false);
  S().addTask?.({ id: task, label: 'Rendering preview', progress: 0, cancel: () => cancelRamPreview() });
  try {
    const r = await buildRamPreview(doc, {
      from: range[0], to: range[1], width: size.width, height: size.height, fps: doc.settings.fps || 30, focus: range[0],
      onProgress: (p) => S().updateTask?.(task, { progress: p }),
      isCurrent: () => sameContent(S().doc, doc),
    });
    if (!sameContent(S().doc, doc)) return;
    if (r.full) S().notify?.('The preview cache is full: only part of the timeline was rendered. Raise the memory limit or lower the cache resolution (GPU panel → Preview cache).');
    if (play && r.complete) {
      S().setTime(range[0]);
      S().setPlaying(true);
    }
  } catch (e) {
    S().notify?.(`Render failed: ${e.message}`, 'error');
  } finally {
    S().removeTask?.(task);
  }
}

export function startAutoCache(player) {
  const S = useStudio.getState;
  let timer = 0;
  let running = false;
  let stopped = false;

  const schedule = () => {
    clearTimeout(timer);
    if (stopped || cacheSettings().mode === 'off') return;
    timer = setTimeout(run, Math.max(0.2, cacheSettings().idle) * 1000);
  };
  // the user did something: stop a background build at once, start again when idle
  const poke = () => {
    if (isAutoBuilding()) cancelRamPreview();
    schedule();
  };

  async function run() {
    if (stopped || running) return;
    const s = S();
    if (!s.doc || s.playing || isBuilding()) return; // stopping playback / the manual build ending pokes again
    if (typeof document !== 'undefined' && document.hidden) return;
    // the cache holds the project composition only
    if (s.prefs.editorMode === 'advanced' && s.compPath.length) return;
    const cs = cacheSettings();
    if (cs.mode === 'off' || (cs.mode === 'auto' && !timelineLoad(s.doc).heavy)) return;
    const size = cacheSize(player, cs.resolution);
    if (!size) return;
    const doc = s.doc;
    const fps = doc.settings.fps || 30;
    const focus = s.time;
    running = true;
    try {
      for (const [from, to] of rangesFor(s, cs.range)) {
        const still = () => !stopped && !S().playing && sameContent(S().doc, doc);
        if (!still()) break;
        const r = await buildRamPreview(doc, { from, to, width: size.width, height: size.height, fps, focus, auto: true, isCurrent: still });
        if (!r.complete) break;
      }
    } catch (e) {
      console.warn('[studio] background cache stopped:', e);
    } finally {
      running = false;
    }
  }

  const unsub = useStudio.subscribe((st, prev) => {
    if (
      st.doc !== prev.doc ||
      st.playing !== prev.playing ||
      (st.time !== prev.time && !st.playing) ||
      st.compPath !== prev.compPath ||
      st.prefs.editorMode !== prev.prefs.editorMode
    ) poke();
  });
  const events = ['pointerdown', 'keydown', 'wheel'];
  const opts = { capture: true, passive: true };
  if (typeof window !== 'undefined') events.forEach((e) => window.addEventListener(e, poke, opts));
  const onVis = () => (document.hidden ? cancelRamPreview() : schedule());
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  // settings changed, or a manual RAM preview finished: look again
  let wasBuilding = false;
  let lastSettings = cacheSettings();
  const offRam = onRamChange((st) => {
    if (cacheSettings() !== lastSettings) {
      lastSettings = cacheSettings();
      poke();
    } else if (wasBuilding && !st.building && !running) schedule();
    wasBuilding = st.building;
  });
  // a file arrived (its frames were placeholders until now): cache again once idle
  const offArrived = onMediaArrived(() => poke());
  schedule();

  return () => {
    stopped = true;
    offArrived();
    clearTimeout(timer);
    if (isAutoBuilding()) cancelRamPreview();
    unsub();
    offRam();
    if (typeof window !== 'undefined') events.forEach((e) => window.removeEventListener(e, poke, opts));
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
  };
}
