'use client';

/*
 * Footer GPU status: what the editor runs on (GPU, graphics API, tier), what it is doing right
 * now (preview fps / resolution, optical flow, hardware export) and a panel to see why and to
 * turn things on: fast GPU, hardware video, tier, battery saver. Works the same on phones
 * (Adreno / Mali / Apple GPUs), with tips for them.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BatteryCharging, BatteryLow, CheckCircle2, Cpu, RefreshCw, Smartphone, X } from 'lucide-react';
import { useStudio } from '../store';
import { getPlayer } from '../engine/player';
import {
  batteryInfo, currentActivity, gpuAdvice, gpuChangePending, onPerfChange, perfProfile, perfSettings, probePerformance, rerunBenchmark,
  setPerfSettings, socFamily, videoEngines,
} from '../engine/perf';
import { Segmented, Switch } from './inspector/controls';
import { InfoTip } from './ui';
import { CacheSettings } from './CacheSettings';
import { gpuStatus } from '../engine/gpu/device';

const TIER_LABEL = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
const STATE_COLOR = { fast: 'var(--s-ok, #30d158)', ok: 'var(--s-ok, #30d158)', slow: '#ffb340', software: 'var(--s-danger, #ef4444)' };

/** Re-render on profile / settings changes and, while open or playing, a few times a second. */
function usePerf(fast) {
  const [, tick] = useState(0);
  useEffect(() => onPerfChange(() => tick((n) => n + 1)), []);
  useEffect(() => {
    probePerformance();
    const t = setInterval(() => tick((n) => n + 1), fast ? 500 : 2000);
    return () => clearInterval(t);
  }, [fast]);
  return perfProfile();
}

export function PerfStatus() {
  // the GPU is only known in the browser: render after mount (no server / client mismatch)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <PerfChip /> : null;
}

function PerfChip() {
  const [open, setOpen] = useState(false);
  const p = usePerf(open);
  const live = getPlayer()?.perfStatus();
  const advice = gpuAdvice(p);
  const busy = currentActivity();
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  // the footer shows a plain "GPU" label; the GPU name, fps and the rest are in the panel it opens
  return (
    <div ref={ref} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        title="GPU and performance details"
        aria-expanded={open}
        className="flex items-center gap-1 h-5 px-1.5 rounded-md hover:bg-[var(--s-hover)]"
        style={{ color: 'var(--s-dim)' }}
      >
        <Cpu className="w-3.5 h-3.5" />
        <span>GPU</span>
      </button>
      {open && <PerfPanel p={p} live={live} advice={advice} busy={busy} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Row({ label, children, ok }) {
  return (
    <div className="flex items-start gap-2 py-1">
      <span className="w-[112px] shrink-0" style={{ color: 'var(--s-faint)' }}>{label}</span>
      <span className="flex-1 min-w-0" style={{ color: ok === false ? '#ffb340' : 'var(--s-text)' }}>{children}</span>
    </div>
  );
}

function PerfPanel({ p, live, advice, busy, onClose }) {
  const s = perfSettings();
  const [reload, setReload] = useState(gpuChangePending());
  const [benching, setBenching] = useState(false);
  const [dec, enc] = videoEngines(p);
  const soc = socFamily(p);
  const bat = batteryInfo();
  const set = (patch) => {
    const r = setPerfSettings(patch);
    setReload(r.reload);
    if ('hwVideo' in patch) {
      // decoders are made per clip: start them again with the new setting
      getPlayer()?.frames.destroy();
      getPlayer()?.invalidate();
    }
    getPlayer()?.invalidate();
  };
  const reloadNow = async () => {
    try {
      await useStudio.getState().save?.();
    } catch {}
    window.location.reload();
  };
  const flowNow = p.flowPlaying === 'full' ? 'full quality' : p.flowPlaying === 'half' ? 'reduced while playing, full when paused' : 'frame blending while playing, full when paused';

  return (
    <div
      className="absolute bottom-7 left-0 z-50 w-[360px] max-w-[calc(100vw-16px)] max-h-[70vh] overflow-auto rounded-xl p-3 text-[12px] shadow-2xl"
      style={{ background: 'var(--s-panel)', border: '1px solid var(--s-line-strong, var(--s-line))', color: 'var(--s-text)' }}
      role="dialog"
      aria-label="GPU and performance"
    >
      <div className="flex items-start gap-2 mb-2">
        <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--s-accent)', color: '#fff' }}>
          {p.mobile ? <Smartphone className="w-4 h-4" /> : <Cpu className="w-4 h-4" />}
        </span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-[13px] truncate">{p.gpu.software ? 'Software rendering (no GPU)' : p.gpu.name}</div>
          <div style={{ color: 'var(--s-dim)' }}>
            {[p.gpu.label, p.gpu.api, soc, p.gpu.discrete ? 'dedicated GPU' : p.mobile ? null : 'integrated GPU'].filter(Boolean).join(' · ')}
          </div>
        </div>
        <button type="button" onClick={onClose} className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--s-hover)]" aria-label="Close"><X className="w-3.5 h-3.5" /></button>
      </div>

      <div className="flex items-start gap-2 rounded-lg p-2 mb-2" style={{ background: 'var(--s-bg)', border: `1px solid ${STATE_COLOR[advice.state]}` }}>
        {advice.state === 'fast' || advice.state === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: STATE_COLOR[advice.state] }} /> : <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: STATE_COLOR[advice.state] }} />}
        <span>{advice.message}</span>
      </div>

      <div className="mb-2">
        <Row label="Performance tier">{TIER_LABEL[p.tier]}{s.tier !== 'auto' ? ' (set by you)' : ''}{p.battery ? ' (battery saver)' : ''}</Row>
        <Row label="Working on">{busy.length ? busy.join(' · ') : live?.playing ? 'Playing the preview' : 'Idle'}</Row>
        <Row label="Preview">
          {live ? `${live.width}×${live.height}` : '—'}
          {live?.playing ? ` · ${live.fps}/${live.target} fps${live.dropped ? ` · ${live.dropped} skipped` : ''}` : ''}
          {live && live.auto < 1 ? ` · Auto at ${Math.round(live.auto * 100)}%` : ''}
        </Row>
        <Row label="Video decoding" ok={p.hwDecode === false || !s.hwVideo ? false : undefined}>
          {!s.hwVideo ? 'Software (hardware video is off)' : p.hwDecode == null ? 'Checking…' : p.hwDecode ? `Hardware · ${dec}` : 'Software (no hardware decoder found)'}
        </Row>
        <Row label="Export encoding" ok={p.hwEncode === false || !s.hwVideo ? false : undefined}>
          {!s.hwVideo ? 'Software' : p.hwEncode == null ? 'Checking…' : p.hwEncode ? `Hardware · ${enc}` : 'Software'}
        </Row>
        <Row label="Effects & colour">GPU shaders (WebGL2{p.gpu.api ? ` on ${p.gpu.api}` : ''})</Row>
        <Row label="Effects engine">{gpuStatus().on ? 'WebGPU for effects that have it, WebGL for the rest' : `WebGL (${gpuStatus().reason || 'WebGPU starting'})`}</Row>
        <Row label="Optical flow" ok={p.gpu.floatTargets ? undefined : false}>{p.gpu.floatTargets ? `On the GPU · ${flowNow}` : 'Not supported here: frame blending is used'}</Row>
        <Row label="GPU benchmark">{benching ? 'Measuring…' : p.bench != null ? `${p.bench} ms per 1080p pass` : 'Not measured yet'}</Row>
        {p.adapters?.dual && <Row label="GPUs found">{[p.adapters.fast?.vendor, p.adapters.low?.vendor].filter(Boolean).map((v) => v.toUpperCase()).join(' + ')} (dual GPU)</Row>}
        {bat && <Row label="Battery">{Math.round(bat.level * 100)}%{bat.charging ? ' · charging' : ' · on battery'}</Row>}
      </div>

      <div className="flex flex-col gap-2 pt-2 border-t" style={{ borderColor: 'var(--s-line)' }}>
        <div>
          <div className="mb-1 font-semibold flex items-center gap-1" style={{ color: 'var(--s-dim)' }}>GPU<InfoTip>Everything runs on this device: decoding, effects, optical flow and export.</InfoTip></div>
          <Segmented
            value={s.gpu}
            onChange={(v) => set({ gpu: v })}
            options={[['auto', 'Auto'], ['fast', 'Fast GPU'], ['battery', 'Battery']]}
          />
          {reload && (
            <div className="flex items-center gap-2 mt-1.5">
              <span className="flex-1" style={{ color: '#ffb340' }}>The GPU switches when the editor reloads.</span>
              <button type="button" className="st-btn sm" onClick={reloadNow}><RefreshCw className="w-3.5 h-3.5" />Save & reload</button>
            </div>
          )}
        </div>
        <label className="flex items-center gap-2">
          <span className="flex-1">Hardware video (decode & export)</span>
          <Switch label="Hardware video" checked={s.hwVideo} onChange={(v) => set({ hwVideo: v })} />
        </label>
        <label className="flex items-center gap-2">
          <span className="flex-1 flex items-center gap-1">{p.batteryLow ? <BatteryLow className="w-3.5 h-3.5" /> : <BatteryCharging className="w-3.5 h-3.5" />}Battery saver (low & unplugged)</span>
          <Switch label="Battery saver" checked={s.batterySaver} onChange={(v) => set({ batterySaver: v })} />
        </label>
        <div>
          <div className="mb-1 font-semibold" style={{ color: 'var(--s-dim)' }}>Performance tier</div>
          <Segmented value={s.tier} onChange={(v) => set({ tier: v })} options={[['auto', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']]} />
        </div>
        <button
          type="button"
          className="st-btn sm self-start"
          disabled={benching}
          onClick={async () => {
            setBenching(true);
            await rerunBenchmark();
            setBenching(false);
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${benching ? 'animate-spin' : ''}`} />Re-test this GPU
        </button>
      </div>

      <CacheSettings />

      {advice.tips.length > 0 && (
        <div className="mt-2 pt-2 border-t flex flex-col gap-2" style={{ borderColor: 'var(--s-line)' }}>
          {advice.tips.map((tip) => (
            <div key={tip.title}>
              <div className="font-semibold mb-0.5">{tip.title}</div>
              <ol className="list-decimal pl-4 flex flex-col gap-0.5" style={{ color: 'var(--s-dim)' }}>
                {tip.steps.map((st) => <li key={st}>{st}</li>)}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
