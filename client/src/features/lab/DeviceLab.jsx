'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy, Download, Loader2, Minus, Play, Trash2, X } from 'lucide-react';
import { detectCapabilities } from './capabilities';
import { gpuStatus, whenGpuReady } from '../studio/engine/gpu/device';
import { benchDecode, benchPlayback, benchTranscode } from './benchmarks';

const RUNS_KEY = 'capflow:lab-runs';
const GB = 2 ** 30;

const loadRuns = () => {
  try {
    return JSON.parse(localStorage.getItem(RUNS_KEY) || '[]');
  } catch {
    return [];
  }
};

function Yes({ value, hint }) {
  if (value === null || value === undefined) return <Minus className="w-4 h-4 text-white/25" aria-label="unknown" />;
  return value ? (
    <span className="inline-flex items-center gap-1 text-emerald-400">
      <Check className="w-4 h-4" aria-label="yes" />
      {hint && <span className="text-[11px] text-white/45">{hint}</span>}
    </span>
  ) : (
    <X className="w-4 h-4 text-rose-400/80" aria-label="no" />
  );
}

function Card({ title, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 sm:p-5 ${className}`}>
      <h2 className="mb-3 text-[13px] font-semibold text-white/80">{title}</h2>
      {children}
    </section>
  );
}

function Rows({ rows }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-[13px]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-white/55 truncate">{label}</dt>
          <dd className="text-right text-white/90 tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const gb = (bytes) => (bytes == null ? '—' : `${(bytes / GB).toFixed(1)} GB`);

export function DeviceLab() {
  const [caps, setCaps] = useState(null);
  const [file, setFile] = useState(null);
  const [label, setLabel] = useState('before');
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState([]);
  const [copied, setCopied] = useState(false);
  const [engine, setEngine] = useState('checking…');
  const videoHost = useRef(null);

  useEffect(() => {
    detectCapabilities().then(setCaps);
    setRuns(loadRuns());
    // the same choice the editor makes on this device
    whenGpuReady().then((g) => setEngine(g ? 'WebGPU' : `WebGL (${gpuStatus().reason})`));
  }, []);

  const saveRuns = (next) => {
    setRuns(next);
    localStorage.setItem(RUNS_KEY, JSON.stringify(next));
  };

  const run = async () => {
    if (!file) return;
    setRunning(true);
    const result = { label, file: file.name, sizeMb: Math.round(file.size / 2 ** 20), at: new Date().toISOString() };
    // each step reports its own error instead of aborting the rest
    const step = async (key, title, fn) => {
      setStatus(`${title}…`);
      try {
        result[key] = await fn((text) => setStatus(`${title}: ${text}`));
      } catch (error) {
        result[key] = { error: String(error?.message ?? error) };
      }
    };
    await step('playback', 'Preview playback', (onStatus) => benchPlayback(file, videoHost.current, { onStatus }));
    await step('decode', 'WebCodecs decode', (onStatus) => benchDecode(file, { onStatus }));
    await step('transcode', 'Decode + encode', (onStatus) => benchTranscode(file, { onStatus }));
    saveRuns([...runs, result]);
    setStatus('');
    setRunning(false);
  };

  const report = () => JSON.stringify({ capabilities: caps, engine, runs }, null, 2);

  const copy = async () => {
    await navigator.clipboard.writeText(report());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([report()], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `framity-device-${Date.now()}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const v = caps?.verdict;

  return (
    <div className="font-apple mx-auto max-w-5xl px-4 py-10 sm:py-14 text-white">
      <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Device check</h1>
      <p className="mt-2 text-[14px] text-white/55 max-w-2xl">
        What this browser can do for editing and exporting video on the device itself, and how fast it does it with a
        real clip. Run it before and after an update and copy the report.
      </p>

      {!caps ? (
        <p className="mt-10 flex items-center gap-2 text-white/60">
          <Loader2 className="w-4 h-4 animate-spin" /> Checking this device…
        </p>
      ) : (
        <>
          <Card title="Verdict" className="mt-8">
            <Rows
              rows={[
                ['Device', `${caps.platform.browser} on ${caps.platform.os}${caps.platform.mobile ? ' (mobile)' : ''}`],
                ['Quality tier', v.tier],
                ['Effects and transitions draw with', engine],
                ['Render in a worker', <Yes key="w" value={v.workerRendering} />],
                ['Export on this device', <Yes key="e" value={v.exportOnDevice} hint={v.exportCodec} />],
                ['Hardware encoder', <Yes key="h" value={v.hardwareEncode} />],
                ['Audio in export', v.audioEncode],
                ['Transparent export', <Yes key="t" value={v.transparentExport} />],
                ['Proxy / preview height', `${v.proxyHeight}p / ${v.previewMaxHeight}p`],
              ]}
            />
            {v.warnings.length > 0 && (
              <ul className="mt-4 space-y-1 text-[12.5px] text-amber-300/90">
                {v.warnings.map((w) => (
                  <li key={w}>• {w}</li>
                ))}
              </ul>
            )}
          </Card>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Card title="Hardware">
              <Rows
                rows={[
                  ['CPU cores', caps.hardware.cores ?? '—'],
                  ['Memory', caps.hardware.memoryGb ? `${caps.hardware.memoryGb} GB` : 'not reported'],
                  ['JS heap limit', caps.hardware.jsHeapLimitMb ? `${caps.hardware.jsHeapLimitMb} MB` : '—'],
                  ['Screen', caps.hardware.screen],
                  ['Touch', <Yes key="t" value={caps.hardware.touch} />],
                  ['WebGPU', <Yes key="g" value={caps.graphics.webgpu.available} hint={caps.graphics.webgpu.vendor} />],
                  ['WebGL2', <Yes key="gl" value={caps.graphics.webgl2.available} />],
                ]}
              />
              {caps.graphics.webgl2.renderer && (
                <p className="mt-2 text-[11px] text-white/35 break-words">{caps.graphics.webgl2.renderer}</p>
              )}
            </Card>

            <Card title="Storage & APIs">
              <Rows
                rows={[
                  ['OPFS', <Yes key="o" value={caps.storage.opfs} />],
                  ['OPFS sync handle (worker)', <Yes key="s" value={caps.workers.opfsSyncHandle} />],
                  ['Used / quota', `${gb(caps.storage.usage)} / ${gb(caps.storage.quota)}`],
                  ['Persistent storage', <Yes key="p" value={caps.storage.persisted} />],
                  ['OffscreenCanvas WebGL2 (worker)', <Yes key="oc" value={caps.workers.offscreenWebgl2} />],
                  ['Wake Lock', <Yes key="wl" value={caps.apis.wakeLock} />],
                  ['AudioWorklet', <Yes key="aw" value={caps.apis.audioWorklet} />],
                  ['Service worker', <Yes key="sw" value={caps.apis.serviceWorker} />],
                  ['Cross-origin isolated', <Yes key="ci" value={caps.apis.crossOriginIsolated} />],
                ]}
              />
            </Card>
          </div>

          <Card title="Codecs (WebCodecs)" className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-white/40">
                  <th className="pb-2 font-medium">Codec</th>
                  <th className="pb-2 font-medium">Tested at</th>
                  <th className="pb-2 font-medium">Decode</th>
                  <th className="pb-2 font-medium">HW decode</th>
                  <th className="pb-2 font-medium">Encode</th>
                  <th className="pb-2 font-medium">HW encode</th>
                </tr>
              </thead>
              <tbody>
                {caps.webcodecs.video.map((row) => (
                  <tr key={row.id} className="border-t border-white/[0.05]">
                    <td className="py-1.5 text-white/85">{row.label}</td>
                    <td className="py-1.5 text-white/45 tabular-nums">{row.size}</td>
                    <td className="py-1.5"><Yes value={row.decode} /></td>
                    <td className="py-1.5"><Yes value={row.decodeHw} /></td>
                    <td className="py-1.5"><Yes value={row.encode} /></td>
                    <td className="py-1.5"><Yes value={row.encodeHw} /></td>
                  </tr>
                ))}
                {caps.webcodecs.audio.map((row) => (
                  <tr key={row.id} className="border-t border-white/[0.05]">
                    <td className="py-1.5 text-white/85">{row.label} (audio)</td>
                    <td className="py-1.5 text-white/45">48 kHz stereo</td>
                    <td className="py-1.5"><Yes value={row.decode} /></td>
                    <td className="py-1.5" />
                    <td className="py-1.5"><Yes value={row.encode} /></td>
                    <td className="py-1.5" />
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card title="Benchmark with a real clip" className="mt-4">
            <p className="text-[12.5px] text-white/50 mb-3">
              Use the same clip every time (e.g. 1080p, 5 minutes). Nothing is uploaded; the file stays on this device.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept="video/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-[13px] text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-white"
              />
              <select
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="h-8 rounded-lg bg-white/[0.06] border border-white/[0.08] px-2 text-[13px]"
              >
                <option value="before">before</option>
                <option value="after">after</option>
              </select>
              <button
                type="button"
                onClick={run}
                disabled={!file || running}
                className="h-8 px-3 rounded-lg bg-brand-gradient text-[13px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Run
              </button>
            </div>
            {status && <p className="mt-3 text-[12.5px] text-white/60">{status}</p>}
            <div ref={videoHost} className="mt-3 max-w-xs" />

            {runs.length > 0 && <RunsTable runs={runs} />}

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={copy} className="h-8 px-3 rounded-lg bg-white/[0.08] text-[13px] inline-flex items-center gap-1.5">
                {copied ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />} Copy report
              </button>
              <button type="button" onClick={download} className="h-8 px-3 rounded-lg bg-white/[0.08] text-[13px] inline-flex items-center gap-1.5">
                <Download className="w-4 h-4" /> Download JSON
              </button>
              {runs.length > 0 && (
                <button
                  type="button"
                  onClick={() => saveRuns([])}
                  className="h-8 px-3 rounded-lg text-[13px] text-white/50 hover:text-white inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> Clear runs
                </button>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

const METRICS = [
  ['Preview fps', (r) => r.playback?.fps],
  ['Preview speed (×realtime)', (r) => r.playback?.realtime],
  ['Dropped frames', (r) => r.playback?.droppedFrames],
  ['Preview seek avg / p95 (ms)', (r) => pair(r.playback?.seekAvgMs, r.playback?.seekP95Ms)],
  ['Decode fps', (r) => r.decode?.fps],
  ['Decode seek avg / p95 (ms)', (r) => pair(r.decode?.seekAvgMs, r.decode?.seekP95Ms)],
  ['Encode speed (×realtime)', (r) => r.transcode?.realtime],
  ['Projected export (s)', (r) => r.transcode?.projectedExportSec],
  ['Encoder', (r) => (r.transcode?.codec ? `${r.transcode.codec}${r.transcode.hardware ? ' HW' : ' SW'}` : null)],
  ['JS heap after (MB)', (r) => r.transcode?.memoryAfterMb ?? r.decode?.memoryAfterMb],
];

const pair = (a, b) => (a == null ? null : `${a} / ${b}`);

function RunsTable({ runs }) {
  const errors = runs.flatMap((r, i) =>
    ['playback', 'decode', 'transcode'].filter((k) => r[k]?.error).map((k) => `Run ${i + 1} ${k}: ${r[k].error}`),
  );
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[480px] text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-white/40">
            <th className="pb-2 font-medium">Metric</th>
            {runs.map((r, i) => (
              <th key={i} className="pb-2 font-medium" title={`${r.file} · ${r.at}`}>
                {r.label} #{i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {METRICS.map(([name, get]) => (
            <tr key={name} className="border-t border-white/[0.05]">
              <td className="py-1.5 text-white/55">{name}</td>
              {runs.map((r, i) => (
                <td key={i} className="py-1.5 tabular-nums text-white/90">
                  {get(r) ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {errors.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[12px] text-rose-300/80">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
