'use client';
/*
 * Markers panel (Premiere style): every sequence marker in time order with its colour, In / Out
 * (a marker can span a range), name and comment. Click a row to jump there; filter by colour;
 * copy them as YouTube chapters or save a CSV.
 */
import { useMemo, useState } from 'react';
import { Bookmark, Copy, Download, Plus, Trash2 } from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime } from '../store';
import { edit, playback } from '../actions';
import { MARKER_COLORS, formatTime } from '../model';
import { downloadBlob } from '../engine/export';

const S = useStudio.getState;
const set = (fn, key) => S().commit(fn, key);
const upd = (id, changes, key) => set((d) => Object.assign(d.markers.find((m) => m.id === id), changes), key && `mk.${id}.${key}`);

/** YouTube chapters: "0:00 Title" lines, the first at 0:00 (YouTube needs that and ≥ 3 chapters). */
function chapters(markers) {
  const hms = (t) => {
    const s = Math.floor(t);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const list = [...markers].sort((a, b) => a.time - b.time);
  const lines = list.map((m) => `${hms(m.time)} ${m.label || 'Chapter'}`);
  if (!list.length || list[0].time >= 1) lines.unshift('0:00 Intro');
  return lines.join('\n');
}

export function MarkersPanel() {
  const markers = useStudio((s) => s.doc.markers || []);
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  const time = useShownTime();
  const [colors, setColors] = useState(() => new Set());
  const list = useMemo(() => [...markers].filter((m) => !colors.size || colors.has(m.color)).sort((a, b) => a.time - b.time), [markers, colors]);
  // the marker the playhead is at (or last passed)
  const current = useMemo(() => [...list].reverse().find((m) => m.time <= time + 1e-3)?.id, [list, time]);

  const toggleColor = (c) => setColors((cur) => {
    const n = new Set(cur);
    n.has(c) ? n.delete(c) : n.add(c);
    return n;
  });
  const copyChapters = async () => {
    try {
      await navigator.clipboard.writeText(chapters(markers));
      S().notify(markers.length + 1 < 3 ? 'Copied. YouTube needs at least 3 chapters: add more markers.' : 'Chapters copied: paste them into the YouTube description');
    } catch {
      S().notify("Couldn't copy to the clipboard", 'error');
    }
  };
  const saveCsv = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Name', 'In', 'Out', 'Duration', 'Comment', 'Color'], ...[...markers].sort((a, b) => a.time - b.time).map((m) => [m.label, formatTime(m.time, fps), formatTime(m.time + (m.duration || 0), fps), formatTime(m.duration || 0, fps), m.note || '', m.color])];
    downloadBlob(new Blob([rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' }), 'markers.csv');
  };

  return (
    <div className="st-mk">
      <div className="st-mk-bar">
        <button type="button" className="st-btn sm" onClick={() => edit.addMarker()} title="Add a marker at the playhead (M)"><Plus className="w-3.5 h-3.5" />Add</button>
        <div className="st-mk-colors" role="group" aria-label="Show colours">
          {MARKER_COLORS.map((c) => (
            <button key={c} type="button" className="st-mk-swatch" style={{ background: c }} aria-pressed={colors.has(c)} title={colors.has(c) ? 'Showing this colour' : 'Show only this colour'} onClick={() => toggleColor(c)} />
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" className="st-htool" title="Copy as YouTube chapters" aria-label="Copy as YouTube chapters" disabled={!markers.length} onClick={copyChapters}><Copy className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-htool" title="Save markers as CSV" aria-label="Save markers as CSV" disabled={!markers.length} onClick={saveCsv}><Download className="w-3.5 h-3.5" /></button>
      </div>
      {!list.length ? (
        <div className="st-es-empty">
          <Bookmark className="w-6 h-6" />
          <p>{markers.length ? 'No markers in the chosen colours.' : 'No markers yet. Press M on the timeline to add one at the playhead.'}</p>
        </div>
      ) : (
        <div className="st-mk-list" role="list">
          {list.map((m) => (
            <div key={m.id} role="listitem" className="st-mk-row" data-current={m.id === current || undefined} onClick={(e) => !e.target.closest('input,textarea,button') && playback.seek(m.time)}>
              <button type="button" className="st-mk-dot" style={{ background: m.color }} title="Change colour" onClick={() => upd(m.id, { color: MARKER_COLORS[(MARKER_COLORS.indexOf(m.color) + 1) % MARKER_COLORS.length] })} />
              <div className="st-mk-main">
                <div className="st-mk-line">
                  <input className="st-mk-name" value={m.label || ''} placeholder="Name" onChange={(e) => upd(m.id, { label: e.target.value }, 'label')} aria-label="Marker name" />
                  <span className="st-mk-time" title="In">{formatTime(m.time, fps)}</span>
                </div>
                <div className="st-mk-line">
                  <input className="st-mk-note" value={m.note || ''} placeholder="Comment" onChange={(e) => upd(m.id, { note: e.target.value }, 'note')} aria-label="Marker comment" />
                  <label className="st-mk-dur" title="Duration (seconds): a range marker">
                    <input type="number" min={0} step={0.1} value={m.duration ? +m.duration.toFixed(2) : ''} placeholder="0" onChange={(e) => upd(m.id, { duration: Math.max(0, Number(e.target.value) || 0) }, 'dur')} aria-label="Marker duration in seconds" />s
                  </label>
                </div>
              </div>
              <button type="button" className="st-htool st-mk-del" title="Delete marker" aria-label="Delete marker" onClick={() => set((d) => (d.markers = d.markers.filter((x) => x.id !== m.id)))}><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
