'use client';

/* Project settings, shown in the inspector when nothing is selected (CapCut-style cards). */
import { Flag, HardDrive, Loader2, MousePointerClick, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { maintain, mediaIdsOf, migrate, storageReport } from '../../db';
import { formatBytes } from '../../media';
import { useOpenStudio as useStudio } from '../../store';
import { FrameRatePicker } from '../FrameRatePicker';
import { ASPECTS, MARKER_COLORS, RESOLUTIONS, aspectLabel, aspectOf, formatTime, frameSize, isCustomCanvas, projectDuration, setAspect, setCanvasSize, fpsLabel } from '../../model';
import { CanvasSizeFields, ratioText } from './CanvasSizeFields';
import { edit } from '../../actions';
import { Card, Segmented, SubLabel, Swatches, Switch } from './controls';
import { Dropdown, InfoTip } from '../ui';
import { SOCIAL_GUIDES, activeGuide, guideFits, setSocialGuide } from '../../socialGuide';

const S = () => useStudio.getState();
const ASPECT_INFO = {
  '9:16': 'Reels · TikTok',
  '16:9': 'YouTube',
  '1:1': 'Square',
  '4:5': 'Portrait post',
  '21:9': 'Cinema',
};
const ORDER = ['9:16', '16:9', '1:1', '4:5', '21:9'];

function AspectGlyph({ aspect, size, on }) {
  const [w, h] = size || ASPECTS[aspect];
  const k = 26 / Math.max(w, h);
  return (
    <span className="h-[30px] flex items-center justify-center">
      <span className="rounded-[4px]" style={{ width: w * k, height: h * k, background: on ? 'var(--s-accent)' : 'transparent', border: on ? 'none' : '1.5px solid var(--s-dim)' }} />
    </span>
  );
}

function SettingRow({ title, hint, checked, onChange }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-medium flex items-center gap-1">{title}{hint && <InfoTip>{hint}</InfoTip>}</div>
      </div>
      <Switch label={title} checked={!!checked} onChange={onChange} />
    </div>
  );
}

export function ProjectSettings() {
  const doc = useStudio((s) => s.doc);
  const prefs = useStudio((s) => s.prefs);
  const set = (fn, key) => S().commit(fn, key);
  const st = doc.settings;
  const { width, height } = frameSize(st);
  const custom = isCustomCanvas(st);
  const duration = projectDuration(doc);
  const docked = useStudio((s) => s.dockActive); // computers have a Markers panel
  const markers = [...doc.markers].sort((a, b) => a.time - b.time);

  return (
    <div className="st-cards">
      {/* name + summary */}
      <div className="st-card p-3">
        <input
          className="w-full bg-transparent outline-none text-[13px] font-semibold rounded-md px-1.5 py-1 -mx-1.5 transition-colors hover:bg-[var(--s-hover)] focus:bg-[var(--s-raised)]"
          value={doc.name}
          aria-label="Project name"
          onChange={(e) => set((d) => (d.name = e.target.value), 'name')}
        />
        <div className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--s-dim)' }}>
          {aspectLabel(st)} · {width}×{height} · {fpsLabel(st.fps)} fps · {formatTime(duration, st.fps, false)} · {doc.clips.length} clip{doc.clips.length === 1 ? '' : 's'}
        </div>
      </div>

      <Card title="Canvas">
        <SubLabel>Aspect ratio</SubLabel>
        <div className="grid grid-cols-3 gap-1.5">
          {ORDER.map((a) => {
            const on = st.aspect === a;
            return (
              <button
                key={a}
                type="button"
                title={ASPECT_INFO[a]}
                onClick={() => set((d) => setAspect(d.settings, a))}
                className="rounded-xl flex flex-col items-center gap-1 pt-1.5 pb-2 transition-all hover:scale-[1.03]"
                style={{ background: on ? 'var(--s-accent-soft)' : 'var(--s-bg)', boxShadow: on ? '0 0 0 2px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)' }}
              >
                <AspectGlyph aspect={a} on={on} />
                <span className="text-[11px] font-semibold leading-none" style={{ color: on ? 'var(--s-text)' : 'var(--s-dim)' }}>{a}</span>
              </button>
            );
          })}
          {/* custom: starts from the current canvas's pixels */}
          <button
            type="button"
            title="Custom size in pixels"
            onClick={() => !custom && set((d) => setCanvasSize(d.settings, width, height))}
            className="rounded-xl flex flex-col items-center gap-1 pt-1.5 pb-2 transition-all hover:scale-[1.03]"
            style={{ background: custom ? 'var(--s-accent-soft)' : 'var(--s-bg)', boxShadow: custom ? '0 0 0 2px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)' }}
          >
            <AspectGlyph size={custom ? aspectOf(st) : [1, 1]} on={custom} />
            <span className="text-[11px] font-semibold leading-none" style={{ color: custom ? 'var(--s-text)' : 'var(--s-dim)' }}>Custom</span>
          </button>
        </div>
        <div className="text-[11px] -mt-0.5" style={{ color: 'var(--s-faint)' }}>{custom ? `Custom · ${ratioText(width, height)}` : ASPECT_INFO[st.aspect]}</div>
        {custom && <CanvasSizeFields settings={st} commit={set} />}

        {guideFits(st) && (
          <>
            <SubLabel>Social media guide</SubLabel>
            <Dropdown value={activeGuide(doc)?.id || 'none'} ariaLabel="Social media guide" onChange={(v) => setSocialGuide(v === 'none' ? null : v)}
              options={[['none', 'None'], ...SOCIAL_GUIDES.map((g) => [g.id, g.name])]} />
            {activeGuide(doc) && <div className="text-[11px] -mt-0.5" style={{ color: 'var(--s-faint)' }}>{activeGuide(doc).about}. Never in the export.</div>}
          </>
        )}

        {!custom && (
          <>
            <SubLabel>Resolution</SubLabel>
            <Segmented value={st.resolution} onChange={(v) => set((d) => (d.settings.resolution = v))} options={Object.keys(RESOLUTIONS).map((r) => [r, r])} />
          </>
        )}

        <SubLabel>Frame rate</SubLabel>
        <FrameRatePicker value={st.fps} onChange={(v) => set((d) => (d.settings.fps = v))} />

        <SubLabel>Background</SubLabel>
        <Swatches compact gradient value={st.background} onChange={(v) => set((d) => (d.settings.background = v), 'bg')} />
      </Card>

      <Card title="Editing">
        <SettingRow
          title="Magnetic main track"
          hint="Clips on the main track always close up, with no gaps."
          checked={st.magnetic}
          onChange={(v) => set((d) => (d.settings.magnetic = v))}
        />
        <SettingRow title="Snapping" hint="Clips snap to the playhead, other clips and markers (N)." checked={prefs.snapping} onChange={(v) => S().setPref('snapping', v)} />
        <SettingRow title="Ripple editing" hint="Trimming or deleting moves later clips to close the gap (R)." checked={prefs.ripple} onChange={(v) => S().setPref('ripple', v)} />
      </Card>

      {docked ? (
        <button type="button" className="st-btn w-full mb-2" onClick={() => S().showPanel('markers')} title="Open the Markers panel"><Flag className="w-3.5 h-3.5" />Markers{markers.length ? ` · ${markers.length}` : ''}</button>
      ) : <Card
        title={`Markers${markers.length ? ` · ${markers.length}` : ''}`}
        actions={
          <button type="button" title="Add a marker at the playhead (M)" aria-label="Add a marker" onClick={(e) => { e.stopPropagation(); edit.addMarker(); }} className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--s-hover)]" style={{ color: 'var(--s-dim)' }}>
            <Plus className="w-3.5 h-3.5" />
          </button>
        }
      >
        {markers.length === 0 ? (
          <button type="button" onClick={() => edit.addMarker()} className="rounded-lg py-4 flex flex-col items-center gap-1.5 transition-colors hover:bg-[var(--s-hover)]" style={{ border: '1.5px dashed var(--s-line-strong)', color: 'var(--s-dim)' }}>
            <Flag className="w-4 h-4" />
            <span className="text-[12px]">Add a marker at the playhead <kbd className="st-kbd">M</kbd></span>
          </button>
        ) : (
          <div className="flex flex-col gap-1">
            {markers.map((m) => (
              <div key={m.id} className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-[var(--s-hover)]">
                <button
                  type="button"
                  title="Change colour"
                  className="w-3.5 h-3.5 rounded-full shrink-0"
                  style={{ background: m.color, boxShadow: '0 0 0 2px var(--s-panel)' }}
                  onClick={() => set((d) => {
                    const mk = d.markers.find((x) => x.id === m.id);
                    mk.color = MARKER_COLORS[(MARKER_COLORS.indexOf(mk.color) + 1) % MARKER_COLORS.length];
                  })}
                />
                <button type="button" className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded" style={{ background: 'var(--s-bg)', color: 'var(--s-accent-text)' }} title="Jump here" onClick={() => S().setTime(m.time)}>
                  {formatTime(m.time, st.fps)}
                </button>
                <input className="flex-1 min-w-0 bg-transparent outline-none text-[12px] rounded px-1 focus:bg-[var(--s-raised)]" value={m.label} onChange={(e) => set((d) => (d.markers.find((x) => x.id === m.id).label = e.target.value), `mk.${m.id}`)} />
                <button type="button" title="Delete marker" className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--s-raised)]" style={{ color: 'var(--s-faint)' }} onClick={() => set((d) => (d.markers = d.markers.filter((x) => x.id !== m.id)))}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>}

      <StorageCard />

      <div className="flex items-center gap-2 px-1 py-3 text-[11px]" style={{ color: 'var(--s-faint)' }}>
        <MousePointerClick className="w-4 h-4 shrink-0" />
        Select a clip on the timeline or the preview to edit it.
      </div>
    </div>
  );
}

/**
 * What the editor keeps on this device. Each file is stored once however many projects use it;
 * "Free up space" merges old duplicate copies, removes files no project uses, and drops proxies
 * of other projects (they are remade if needed).
 */
function StorageCard() {
  const [rep, setRep] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const refresh = () => storageReport().then(setRep).catch(() => setRep(null));
  useEffect(() => {
    refresh();
  }, []);
  const clean = async () => {
    setMsg('');
    const st = useStudio.getState();
    const keep = [st.doc, ...st.past, ...st.future].filter(Boolean).flatMap(mediaIdsOf);
    try {
      const before = rep?.usage || 0;
      if (rep?.oldFiles) {
        setBusy('Merging duplicate copies…');
        await migrate((f) => setBusy(`Merging duplicate copies… ${Math.round(f * 100)}%`));
      }
      setBusy('Removing unused files…');
      const r = await maintain({ keep, grace: 10 * 60e3, trim: true });
      const next = await storageReport();
      setRep(next);
      const freed = Math.max(0, before - (next?.usage || 0));
      setMsg(freed > 1e6 ? `Freed ${formatBytes(freed)}.` : r.removed || r.trimmed ? 'Cleaned up.' : 'Nothing to clean up.');
    } catch (e) {
      setMsg(`Couldn't clean up: ${e.message}`);
    } finally {
      setBusy('');
    }
  };
  const pct = rep?.quota ? Math.min(100, (rep.usage / rep.quota) * 100) : 0;
  return (
    <Card title="Storage on this device" defaultOpen={false}>
      {!rep ? (
        <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>Checking…</p>
      ) : (
        <>
          <div className="flex items-center gap-2 text-[12px]">
            <HardDrive className="w-4 h-4 shrink-0" style={{ color: 'var(--s-dim)' }} />
            <span className="flex-1">{formatBytes(rep.usage)} used{rep.quota ? ` of ${formatBytes(rep.quota)} available to this site` : ''}</span>
          </div>
          {rep.quota > 0 && (
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--s-bg)' }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct > 80 ? 'var(--s-danger)' : 'var(--s-accent)' }} />
            </div>
          )}
          <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>
            {rep.files} file{rep.files === 1 ? '' : 's'} stored once, used {rep.uses}× across your projects · {rep.proxies} optimized cop{rep.proxies === 1 ? 'y' : 'ies'}
            {rep.oldFiles ? ` · ${rep.oldFiles} older cop${rep.oldFiles === 1 ? 'y' : 'ies'} to merge` : ''}
          </p>
          <div className="flex items-center gap-1.5">
            <button type="button" className="st-btn sm" disabled={!!busy} onClick={clean}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              {busy || 'Free up space'}
            </button>
            <InfoTip>Removes files no project uses, merges duplicate copies, and drops optimized copies of other projects (remade when needed). Nothing in your projects is lost.</InfoTip>
          </div>
          {msg && <p className="text-[11px]" style={{ color: 'var(--s-dim)' }}>{msg}</p>}
        </>
      )}
    </Card>
  );
}
