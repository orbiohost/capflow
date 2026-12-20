'use client';

/*
 * Preview speed test: opens on the phone that lags, one tap, then a table to copy and send.
 * The measuring is in previewBench.js.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy, Loader2, Play, Square } from 'lucide-react';
import { DRAGS, HEAVY, SCENES, runPreviewBench } from './previewBench';

const COLUMNS = [
  ['fps', 'Frames a second', (r) => (r.fps == null ? '—' : `${r.fps} / ${r.target}`)],
  ['late', 'Late frames', (r) => (r.late == null ? '—' : `${r.late}%`)],
  // per second, so 60 and 30 frames a second compare fairly
  ['drawAvg', 'Drawing work', (r) => (r.drawAvg == null ? '—' : `${Math.round(r.drawAvg * r.fps)} ms a second`)],
  ['blockedP95', 'Touch delay', (r) => (r.blockedP95 == null ? '—' : `${r.blockedP95} ms`)],
];

const DRAG_COLUMNS = [
  ['pictures', 'New pictures a second', (r) => (r.pictures == null ? '—' : r.pictures)],
  ['freeze', 'Longest freeze', (r) => (r.freeze == null ? '—' : `${r.freeze} ms`)],
  ['settle', 'Exact frame after stopping', (r) => (r.settle == null ? '—' : `${r.settle} ms`)],
];

const HEAVY_COLUMNS = [
  ['updates', 'Pictures a second', (r) => (r.updates == null ? '—' : r.updates)],
  ['freeze', 'Longest freeze', (r) => (r.freeze == null ? '—' : `${r.freeze} ms`)],
  ['behind', 'Caught up after letting go', (r) => (r.behind == null ? '—' : `${r.behind} ms`)],
];

function Compare({ name, heads, rows: [a, b], columns }) {
  return (
    <section>
      <h2 className="text-[13px] font-semibold text-white/85">{name}</h2>
      <table className="mt-1 w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-[12px] text-white/45"><th className="font-normal">&nbsp;</th>{heads.map((h) => <th key={h} className="font-normal">{h}</th>)}</tr>
        </thead>
        <tbody>
          {columns.map(([key, label, show]) => (
            <tr key={key} className="border-t border-white/[0.06]">
              <td className="py-1 text-white/55">{label}</td>
              <td className="py-1">{show(a)}</td>
              <td className="py-1">{b ? show(b) : '…'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(a.error || b?.error) && <p className="text-[12px] text-rose-300">{a.error || b.error}</p>}
    </section>
  );
}

export function PreviewLab() {
  const canvas = useRef(null);
  const stop = useRef(null);
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => () => stop.current?.abort(), []);

  const run = async () => {
    setRows([]);
    setReport(null);
    setError('');
    setStatus('Starting');
    stop.current = new AbortController();
    let lock = null;
    navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    try {
      const r = await runPreviewBench(canvas.current, {
        file, signal: stop.current.signal, onStatus: setStatus, onResult: (row) => setRows((list) => [...list, row]),
      });
      setReport(r);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      lock?.release?.().catch(() => {});
      setStatus('');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 1));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError('Could not copy. Take a screenshot instead.');
    }
  };

  const at = (scene, way) => rows.find((r) => r.scene === scene && r.way === way);

  return (
    <div className="font-apple mx-auto max-w-2xl px-4 py-8 text-white">
      <h1 className="text-2xl font-semibold tracking-tight">Preview speed test</h1>
      <p className="mt-2 text-[14px] text-white/60">
        Plays five short test projects in the editor’s preview, with the old settings and the new ones, then drags
        the slider of heavy effects and the playhead over a clip. It takes about four minutes. Keep this page open and don’t touch the screen. Nothing is uploaded.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {status ? (
          <button type="button" onClick={() => stop.current?.abort()} className="h-11 px-4 rounded-xl bg-white/10 text-[14px] font-medium inline-flex items-center gap-2">
            <Square className="w-4 h-4" /> Stop
          </button>
        ) : (
          <button type="button" onClick={run} className="h-11 px-4 rounded-xl bg-brand-gradient text-[14px] font-medium inline-flex items-center gap-2">
            <Play className="w-4 h-4" /> Start test
          </button>
        )}
        {report && (
          <button type="button" onClick={copy} className="h-11 px-4 rounded-xl bg-white/10 text-[14px] inline-flex items-center gap-2">
            {copied ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />} Copy results
          </button>
        )}
      </div>
      <label className="mt-3 block text-[13px] text-white/55">
        Use my own video instead (optional, 8 seconds or longer)
        <input type="file" accept="video/*" disabled={!!status} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="mt-1 block w-full text-[13px] file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
      </label>

      <p className="mt-4 min-h-5 text-[13px] text-white/70" role="status">
        {status && <><Loader2 className="inline w-4 h-4 animate-spin mr-1.5" />{status}</>}
      </p>
      {error && <p role="alert" className="text-[13px] text-rose-300">{error}</p>}

      <canvas ref={canvas} className="mt-2 mx-auto block rounded-xl bg-black" style={{ height: '46vh', aspectRatio: '9 / 16' }} />

      {rows.length > 0 && (
        <div className="mt-5 space-y-4">
          {SCENES.filter(([id]) => at(id, 'before')).map(([id, name]) => (
            <Compare key={id} name={name} heads={['Before', 'Now']} rows={[at(id, 'before'), at(id, 'now')]} columns={COLUMNS} />
          ))}
          <p className="text-[12px] text-white/45">
            Frames a second shows what was drawn and what the settings asked for. “Now” asks for 30 on phones, the project’s own rate, so look for fewer late frames, less drawing work and a lower touch delay.
          </p>
          {HEAVY.filter(([id]) => at(id, 'before')).map(([id, name]) => (
            <Compare key={id} name={name} heads={['Before', 'Now']} rows={[at(id, 'before'), at(id, 'now')]} columns={HEAVY_COLUMNS} />
          ))}
          {DRAGS.filter(([id]) => at(id, 'original')).map(([id, name]) => (
            <Compare key={id} name={name} heads={['Original file', 'Light copy']} rows={[at(id, 'original'), at(id, 'copy')]} columns={DRAG_COLUMNS} />
          ))}
        </div>
      )}
    </div>
  );
}
