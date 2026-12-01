'use client';

/*
 * "Preview cache" section of the footer's GPU panel: how the editor caches rendered frames
 * (After Effects style RAM preview / cache when idle), how heavy the timeline is, what is
 * cached now, and a purge button.
 */
import { Loader2, Trash2, Zap } from 'lucide-react';
import { useStudio } from '../store';
import { autoBudget, cacheSettings, cachedRuns, clearRamPreview, loadSegments, ramBudget, sameContent, setCacheSettings, timelineLoad, useRamPreview } from '../engine/ramPreview';
import { renderTimeline } from '../engine/autoCache';
import { getPlayer } from '../engine/player';
import { Segmented } from './inspector/controls';
import { InfoTip } from './ui';

const MB = 1024 ** 2;
/** "3.2 s" / "1 min 05 s" */
export const fmtSecs = (x) => (x >= 60 ? `${Math.floor(x / 60)} min ${String(Math.round(x % 60)).padStart(2, '0')} s` : `${x < 10 ? x.toFixed(1) : Math.round(x)} s`);
const LEVEL = {
  red: { color: '#ff453a', label: 'needs rendering to play in real time' },
  yellow: { color: '#ffd60a', label: 'may not play in real time' },
  none: { color: 'var(--s-faint, #666)', label: 'not rendered (plays live)' },
};
const GREEN = 'var(--s-ok, #30d158)';

/**
 * The render bar under the timeline ruler, as in Premiere / After Effects: green = rendered
 * (cached, plays in real time), red = too heavy to play live, yellow = may stutter, grey = not
 * rendered but light enough to play live. `xOf` maps seconds to pixels.
 */
export function RenderBar({ xOf, height = 2, className = '' }) {
  const doc = useStudio((s) => s.doc);
  const ram = useRamPreview();
  const segs = loadSegments(doc);
  const runs = ram.frames.size && sameContent(ram.doc, doc) ? cachedRuns() : [];
  const fps = ram.fps || doc.settings.fps || 30;
  const box = (key, a, b, bg, opacity = 1) => (
    <span key={key} className="absolute top-0 bottom-0" style={{ left: xOf(a), width: Math.max(1, xOf(b) - xOf(a)), background: bg, opacity }} />
  );
  return (
    <div className={`absolute left-0 right-0 bottom-0 pointer-events-none ${className}`} style={{ height }} aria-hidden>
      {segs.map((sg) => box(`s${sg.from}`, sg.from, sg.to, LEVEL[sg.level].color, sg.level === 'none' ? 0.5 : 0.9))}
      {runs.map(([a, b]) => box(`g${a}`, a / fps, (b + 1) / fps, GREEN, 0.8))}
    </div>
  );
}

/** Tooltip text for the render controls: legend, progress, time left, last render. */
function renderTip(ram, doc) {
  const segs = loadSegments(doc);
  const len = (lv) => segs.filter((x) => x.level === lv).reduce((n, x) => n + x.to - x.from, 0);
  const lines = [];
  if (ram.building) lines.push(`${ram.auto ? 'Caching in the background' : 'Rendering'}: ${Math.round(ram.progress * 100)}%${ram.eta ? ` · about ${fmtSecs(ram.eta)} left` : ''}${ram.msPerFrame ? ` · ${Math.round(ram.msPerFrame)} ms per frame` : ''}`);
  else if (ram.last) lines.push(`Last render: ${ram.last.frames} frames in ${fmtSecs(ram.last.seconds)}${ram.last.complete ? '' : ' (stopped)'}`);
  const fps = ram.fps || doc.settings.fps || 30;
  const cached = sameContent(ram.doc, doc) ? ram.frames.size / fps : 0;
  lines.push(`Rendered: ${fmtSecs(cached)}${len('red') ? ` · red: ${fmtSecs(len('red'))}` : ''}${len('yellow') ? ` · yellow: ${fmtSecs(len('yellow'))}` : ''}`);
  lines.push('', 'Green: rendered, plays in real time', `Red: ${LEVEL.red.label}`, `Yellow: ${LEVEL.yellow.label}`, `Grey: ${LEVEL.none.label}`);
  return lines.join('\n');
}

/** Ruler-head button: Render In to Out (Enter); while rendering shows the progress, click stops. */
export function RenderButton() {
  const doc = useStudio((s) => s.doc);
  const ram = useRamPreview();
  const manual = ram.building && !ram.auto;
  const red = loadSegments(doc).some((x) => x.level === 'red');
  const tip = `${manual ? 'Stop rendering' : 'Render the timeline and play it (Enter)'}\n${renderTip(ram, doc)}`;
  return (
    <button type="button" className="st-render-btn flex items-center gap-1 h-5 px-1 rounded-md shrink-0 hover:bg-[var(--s-hover)] tabular-nums text-[10px]" title={tip} aria-label={manual ? 'Stop rendering' : 'Render the timeline'} aria-pressed={manual}
      onClick={() => renderTimeline(getPlayer())} style={{ color: ram.building ? GREEN : red ? LEVEL.red.color : 'var(--s-dim)' }}>
      {ram.building ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
      {ram.building && <span>{Math.round(ram.progress * 100)}%</span>}
    </button>
  );
}

/** Footer: what is rendering now / how long the last render took. */
export function RenderStatus() {
  const doc = useStudio((s) => s.doc);
  const ram = useRamPreview();
  const fps = ram.fps || doc.settings.fps || 30;
  const cached = sameContent(ram.doc, doc) ? ram.frames.size : 0;
  let text;
  if (ram.building) text = `${ram.auto ? 'Caching' : 'Rendering'} ${Math.round(ram.progress * 100)}%${ram.eta ? ` · ${fmtSecs(ram.eta)} left` : ''}`;
  else if (ram.last && cached) text = `Rendered ${fmtSecs(cached / fps)} · took ${fmtSecs(ram.last.seconds)}`;
  else if (cached) text = `Rendered ${fmtSecs(cached / fps)}`;
  else text = loadSegments(doc).some((x) => x.level === 'red') ? 'Needs render' : 'Not rendered';
  return (
    <span className="shrink-0 flex items-center gap-1 tabular-nums" title={renderTip(ram, doc)} style={{ color: ram.building || cached ? GREEN : undefined }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: ram.building || cached ? GREEN : loadSegments(doc).some((x) => x.level === 'red') ? LEVEL.red.color : 'var(--s-faint)' }} />
      {text}
    </span>
  );
}
const fmt = (bytes) => (bytes >= 1024 * MB ? `${(bytes / 1024 / MB).toFixed(1)} GB` : `${Math.round(bytes / MB)} MB`);

function Field({ label, tip, children }) {
  return (
    <div>
      <div className="mb-1 font-semibold flex items-center gap-1" style={{ color: 'var(--s-dim)' }}>{label}{tip && <InfoTip>{tip}</InfoTip>}</div>
      {children}
    </div>
  );
}

export function CacheSettings() {
  const ram = useRamPreview(); // re-renders on cache and settings changes
  const doc = useStudio((s) => s.doc);
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const s = cacheSettings();
  const load = timelineLoad(doc);
  const budget = ramBudget();
  const fps = doc?.settings.fps || 30;
  const seconds = ram.frames.size / fps;
  const status = ram.building ? `${ram.auto ? 'Caching in the background' : 'RAM preview'} · ${Math.round(ram.progress * 100)}%` : ram.frames.size ? 'Ready' : 'Empty';

  return (
    <div className="flex flex-col gap-2 pt-2 mt-2 border-t" style={{ borderColor: 'var(--s-line)' }}>
      <div className="font-semibold text-[12px] flex items-center gap-1">
        Preview cache
        <InfoTip>Renders frames ahead of time and keeps them in memory, so heavy parts of the timeline (stacked effects, motion blur, masks, 3D, AI cutouts) play and scrub in real time. Green on the timeline ruler = cached. Editing a layer only re-renders the frames it touches.</InfoTip>
      </div>

      <div className="rounded-lg p-2 flex flex-col gap-0.5" style={{ background: 'var(--s-bg)', border: '1px solid var(--s-line)' }}>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: load.heavy ? '#ffb340' : 'var(--s-ok, #30d158)' }} />
          <span className="flex-1">Timeline load: <b>{load.heavy ? 'Heavy' : 'Light'}</b> <span style={{ color: 'var(--s-faint)' }}>(score {load.score}{load.ms ? ` · ${load.ms} ms/frame, ${load.budget} ms for real time` : ''})</span></span>
        </div>
        <div style={{ color: 'var(--s-dim)' }}>Busiest moment: {load.reasons.join(', ')}</div>
        <div style={{ color: 'var(--s-dim)' }}>
          {status} · {ram.frames.size} frames ({seconds.toFixed(1)} s{ram.w ? ` at ${ram.w}×${ram.h}` : ''}) · {fmt(ram.bytes)} of {fmt(budget)}
        </div>
        {ram.building && ram.eta > 0 && <div style={{ color: 'var(--s-dim)' }}>About {fmtSecs(ram.eta)} left · {Math.round(ram.msPerFrame)} ms per frame</div>}
        {!ram.building && ram.last && <div style={{ color: 'var(--s-dim)' }}>Last render: {ram.last.frames} frames in {fmtSecs(ram.last.seconds)} ({Math.round((ram.last.seconds * 1000) / ram.last.frames)} ms per frame)</div>}
        <div className="h-1 rounded-full overflow-hidden mt-0.5" style={{ background: 'var(--s-line)' }}>
          <div className="h-full" style={{ width: `${Math.min(100, (ram.bytes / budget) * 100)}%`, background: 'var(--s-ok, #30d158)' }} />
        </div>
      </div>

      <Field label="Cache when idle" tip="After a moment without clicks, keys or edits, frames around the playhead are rendered in the background. Any input pauses it at once. 'Heavy only' waits until the timeline is too heavy to play in real time.">
        <Segmented value={s.mode} onChange={(v) => setCacheSettings({ mode: v })} options={[['auto', 'Heavy only'], ['always', 'Always'], ['off', 'Off']]} />
      </Field>
      <Field label="Start after">
        <Segmented value={s.idle} onChange={(v) => setCacheSettings({ idle: v })} options={[[0.5, '0.5 s'], [1.5, '1.5 s'], [3, '3 s'], [6, '6 s']]} />
      </Field>
      <Field label="What to cache">
        <Segmented value={s.range} onChange={(v) => setCacheSettings({ range: v })} options={[['playhead', 'From playhead'], ['region', advanced ? 'Work area' : 'Whole timeline']]} />
      </Field>
      <Field label="Cache resolution" tip="Auto matches the viewer's size. Lower resolutions fit many more frames in memory; Full is what the export looks like.">
        <Segmented value={s.resolution} onChange={(v) => setCacheSettings({ resolution: v })} options={[['auto', 'Auto'], [1, 'Full'], [0.5, 'Half'], [0.25, 'Quarter']]} />
      </Field>
      <Field label="Memory limit" tip={`Auto uses about a fifth of this device's memory (${fmt(autoBudget())}). When it is full, the frames furthest from the playhead make room.`}>
        <Segmented value={s.budgetMB} onChange={(v) => setCacheSettings({ budgetMB: v })} options={[[0, 'Auto'], [512, '512 MB'], [1024, '1 GB'], [2048, '2 GB'], [4096, '4 GB']]} />
      </Field>
      <button type="button" className="st-btn sm self-start" disabled={!ram.frames.size} onClick={clearRamPreview}>
        <Trash2 className="w-3.5 h-3.5" />Purge cache
      </button>
    </div>
  );
}
