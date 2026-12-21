/*
 * Render the timeline ahead of time (Enter, or the bolt button): frames from the playhead (CTI) to
 * the end are rendered into the preview cache (engine/ramPreview.js), then played in real time.
 * Nothing is ever rendered without the user asking: a background build competes with the live
 * preview for the decoder and the GPU, and makes it stutter.
 */
import { useStudio, workRange } from '../store';
import { frameSize, projectDuration } from '../model';
import { buildRamPreview, cacheSettings, cancelRamPreview, isBuilding, sameContent } from './ramPreview';

/** The size frames are cached at for this resolution setting. */
function cacheSize(player, resolution) {
  const { doc } = useStudio.getState();
  const full = frameSize(doc.settings);
  if (resolution === 'auto' || !resolution) {
    // the viewer's size, but never past the project's (inside a small pre-comp the viewer draws
    // bigger than the project so its area is sharp; cached frames would only cost memory)
    const s = player?.renderSize(false);
    if (!s) return null;
    const k = Math.min(1, full.width / s.width, full.height / s.height);
    return { ...s, width: Math.max(2, Math.round(s.width * k)), height: Math.max(2, Math.round(s.height * k)) };
  }
  const k = Number(resolution) || 1;
  return { width: Math.max(2, Math.round(full.width * k)), height: Math.max(2, Math.round(full.height * k)) };
}

/**
 * What to render, [from, to] in seconds: the playhead to the end (the Out point where playback
 * stops there). As with Play, a playhead at the end or outside In → Out starts from the beginning.
 */
function rangeFromPlayhead(state) {
  const end = projectDuration(state.doc);
  const wr = workRange(state);
  const a = wr ? wr.start : 0;
  const b = wr ? Math.min(wr.end, end) : end;
  if (!(b > a)) return null;
  const fps = state.doc.settings.fps || 30;
  // the start of the frame the playhead is on
  const t = Math.floor(state.time * fps + 1e-6) / fps;
  return [t < a || t >= b - 1 / fps - 1e-6 ? a : t, b];
}

/**
 * Render from the playhead, then play from there. Called again while rendering: stop. Starting
 * playback or editing stops it too; the frames already rendered are kept.
 */
export async function renderTimeline(player) {
  const S = useStudio.getState;
  if (isBuilding()) return cancelRamPreview();
  const s = S();
  if (!s.doc) return;
  if (s.compPath.length) return s.notify?.('Rendering works on the project composition. Go back to it to render.');
  const range = rangeFromPlayhead(s);
  if (!range) return s.notify?.('Nothing to render yet: add a clip to the timeline.');
  const size = cacheSize(player, cacheSettings().resolution);
  if (!size) return;
  const [from, to] = range;
  const doc = s.doc;
  const task = 'render-preview';
  S().setPlaying(false);
  S().addTask?.({ id: task, label: 'Rendering preview', progress: 0, cancel: () => cancelRamPreview() });
  try {
    const r = await buildRamPreview(doc, {
      from, to, width: size.width, height: size.height, fps: doc.settings.fps || 30,
      onProgress: (p) => S().updateTask?.(task, { progress: p }),
      isCurrent: () => !S().playing && sameContent(S().doc, doc),
    });
    if (S().playing || !sameContent(S().doc, doc)) return;
    if (r.full) S().notify?.('The preview cache is full: only the first part was rendered. Raise the memory limit or lower the cache resolution (GPU panel → Preview cache).');
    if (r.complete || r.full) {
      S().setTime(from);
      S().setPlaying(true);
    }
  } catch (e) {
    S().notify?.(`Render failed: ${e.message}`, 'error');
  } finally {
    S().removeTask?.(task);
  }
}
