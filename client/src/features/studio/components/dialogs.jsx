'use client';

import { useBack } from '../mobile/back';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, FileVideo, Film, HardDriveDownload, ListOrdered, Loader2, Lock, Minimize2, Package, X } from 'lucide-react';
import { backgroundWork, haptic, keepAwake, notify, requestNotifications } from '../../platform';
import { PROJECT_EXT, buildProjectFile, chooseSaveTarget, planProjectFile, safeFileName } from '../projectFile';
import { useStudio } from '../store';
import { allPanels } from '../shell/dock';
import { currentLayout } from '../shell/workspaces';
import { ASPECTS, aspectLabel, aspectOf, formatTime, frameSize, projectDuration, setAspect, FRAME_RATES, fpsLabel } from '../model';
import { deviceCanvasMax } from '../engine/perf';
import { gpuStatus, onGpuChange } from '../engine/gpu/device';
import { webgpuOnlyEffects } from '../engine/gpu/needs';
import { getPlayer } from '../engine/player';
import { canEncodeVideo } from 'mediabunny';
import { AUDIO_RATES, CODEC_EFFICIENCY, EXPORT_FORMATS, PLATFORM_PRESETS, QUALITY_PRESETS, VIDEO_CODECS, bitrateForSize, bitsPerPixel, downloadBlob, exportProject, proresBitrate, suggestedBitrate } from '../engine/export';
import { SHORTCUTS } from '../shortcuts';
import { useT } from '../i18n';
import { WATERMARK_TEXT, exportLimits, maxShortSide } from '../plan';
import { Btn, InfoTip, Modal, NumberBox, Select, Tabs, askConfirm } from './ui';
import { ShortcutEditor } from './ShortcutEditor';
import { RenderQueue } from '../advanced/RenderQueue';
import { useRenderQueue } from '../advanced/renderQueue';

const S = () => useStudio.getState();
let exportSeq = 0;

/**
 * Start an export as a background task: the dialog can be closed and editing continues;
 * the status bar shows progress with a cancel button.
 */
function startExport(opts, fileName) {
  const id = `export_${++exportSeq}`;
  const controller = new AbortController();
  S().addTask({ id, label: `Exporting ${fileName}`, progress: 0, cancel: () => controller.abort(), kind: 'export' });
  // in another tab: the tab title shows the progress, and a system notification says when it's done
  const title = document.title;
  // keep the screen on; on Android a foreground service keeps the export going with it off
  keepAwake(true);
  const work = backgroundWork(`Exporting ${fileName}`);
  const onProgress = (p, label) => {
    S().updateTask(id, { progress: p, detail: label });
    work.then((w) => w.update(p, label));
    if (document.hidden) document.title = `${Math.round(p * 100)}% · Exporting`;
    else if (document.title !== title) document.title = title;
  };
  const promise = exportProject(S().doc, opts, onProgress, controller.signal)
    .then(async (blob) => {
      work.then((w) => w.done());
      const saved = await downloadBlob(blob, fileName);
      if (!saved) {
        S().notify('Export finished, but not saved (the save was cancelled)', 'error');
        return blob;
      }
      const where = saved.where === 'gallery' ? ' to the Gallery' : saved.path ? ` to ${saved.path}` : '';
      S().notify(`Exported ${saved.name || fileName}${where}`);
      haptic('success');
      notify('Export finished', saved.name || fileName, { tag: id });
      return blob;
    })
    .catch((e) => {
      if (!e.cancelled) S().notify(`Export failed: ${e.message}`, 'error');
      else S().notify('Export cancelled');
      return null;
    })
    .finally(() => {
      work.then((w) => w.done());
      keepAwake(false);
      S().removeTask(id);
      document.title = title;
    });
  return { id, promise, cancel: () => controller.abort() };
}

const RESOLUTIONS = [[480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']];
const QUALITIES = [['small', 'Small'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['max', 'Max']];
const SIZE_MODES = [['quality', 'Quality'], ['size', 'File size'], ['bitrate', 'Bitrate']];
// common upload limits, so people don't have to remember them
const SIZE_TARGETS = [[8, '8 MB', 'Discord'], [16, '16 MB', 'WhatsApp'], [25, '25 MB', 'Email'], [100, '100 MB', '']];
const CONTENTS = [['all', 'Everything'], ['captions', 'Captions only']];
const BACKGROUNDS = [['project', 'Normal'], ['transparent', 'Transparent'], ['green', 'Green screen']];
const ALPHA_CODECS = ['vp9', 'vp8'];
const AUDIO_NAME = { mp4: 'AAC', mov: 'AAC', webm: 'Opus', mp3: 'MP3', wav: 'PCM' };
// below this many bits per pixel per frame the picture turns blocky
const BLOCKY_BPP = 0.03;

const fmtSize = (mb) => (mb < 1 ? `${Math.max(0.1, mb).toFixed(1)} MB` : mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1000).toFixed(1)} GB`);
const fmtClock = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
const safeName = (name) => (name || '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'export';

/** A still of the frame under the playhead, for the dialog's preview. */
function useStill() {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    const c = getPlayer()?.canvas;
    if (!c?.width) return;
    try {
      setSrc(c.toDataURL('image/jpeg', 0.8));
    } catch {}
  }, []);
  return src;
}

/** Segmented control: one choice from a short row. options: [[value, label, { disabled, title, badge }]] */
function Seg({ value, onChange, options, label }) {
  return (
    <div className="st-xp-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l, extra = {}]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-locked={extra.locked || undefined} disabled={extra.disabled} title={extra.title} onClick={() => onChange(v)}>
          {extra.locked && <Lock className="w-2.5 h-2.5" />}
          {l}
        </button>
      ))}
    </div>
  );
}

function Field({ label, hint, info, children }) {
  return (
    <div className="st-xp-field">
      <span className="st-xp-flabel inline-flex items-center gap-1">{label}{info && <InfoTip>{info}</InfoTip>}</span>
      <div className="st-xp-fctl">
        {children}
        {hint && <p className="st-xp-hint">{hint}</p>}
      </div>
    </div>
  );
}

export function ExportDialog({ onClose, defaults = null }) {
  const t = useT();
  const doc = useStudio((s) => s.doc);
  const tasks = useStudio((s) => s.tasks);
  const time = useStudio((s) => s.time);
  const still = useStill();
  const full = frameSize(doc.settings);
  const total = projectDuration(doc);
  // a video of the AI Editor knows until when its offer is good
  const ended = doc.ai?.until && doc.ai.until < new Date().toISOString().slice(0, 10) ? doc.ai.until : null;
  const [preset, setPreset] = useState('custom');
  const [name, setName] = useState(() => safeName(doc.name));
  // an AI assistant's export request (MCP) may pick the format
  const [format, setFormat] = useState(() => (defaults?.format && EXPORT_FORMATS.some((f) => f.id === defaults.format) ? defaults.format : 'mp4'));
  const [height, setHeight] = useState(() => Math.min(full.width, full.height, { '720p': 720, '1080p': 1080, '4K': 2160 }[defaults?.resolution] || Infinity));
  const [fps, setFps] = useState(doc.settings.fps);
  const [quality, setQuality] = useState('high');
  const [sizeMode, setSizeMode] = useState('quality'); // quality | size | bitrate
  const [bitrate, setBitrate] = useState(10);
  const [targetMb, setTargetMb] = useState(25);
  const [codec, setCodec] = useState('avc');
  const [audioKbps, setAudioKbps] = useState(192);
  const [codecOk, setCodecOk] = useState({});
  const [range, setRange] = useState(() => (doc.workArea?.end > doc.workArea?.start ? 'work' : 'all'));
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(total);
  const [running, setRunning] = useState(null);
  const [limits, setLimits] = useState(null);
  const [content, setContent] = useState('all'); // all | captions
  const [background, setBackground] = useState('project'); // project | transparent | green
  const [queueOpen, setQueueOpen] = useState(false);
  const rqCount = useRenderQueue((s) => s.items.filter((x) => x.status === 'queued' || x.status === 'rendering').length);
  useEffect(() => {
    exportLimits().then(setLimits);
  }, []);
  // effects only WebGPU draws: named here when WebGPU isn't drawing (they'd pass their layer through)
  const gpuOnly = useMemo(() => webgpuOnlyEffects(doc), [doc]);
  const [gpu, setGpu] = useState(() => gpuStatus());
  useEffect(() => onGpuChange(() => setGpu(gpuStatus())), []);
  const cap = maxShortSide(limits);
  const [aw, ah] = aspectOf(doc.settings);
  // this device's GPU limit on the long side, as a short side (a large custom canvas)
  const devCap = Math.floor((deviceCanvasMax() * Math.min(aw, ah)) / Math.max(aw, ah) / 2) * 2;
  const fullShort = Math.min(full.width, full.height);
  // the canvas's own short side, when it isn't one of the usual resolutions (custom canvases)
  const resolutions = RESOLUTIONS.some(([v]) => v === fullShort) ? RESOLUTIONS : [...RESOLUTIONS, [fullShort, `Canvas ${fullShort}p`]].sort((a, b) => a[0] - b[0]);
  const alpha = background === 'transparent';
  // the formats that carry transparency
  const fmt = EXPORT_FORMATS.find((f) => f.id === format && (!alpha || f.alpha)) || EXPORT_FORMATS.find((f) => f.id === 'webm');
  const formats = EXPORT_FORMATS.filter((f) => (content === 'all' || f.kind !== 'audio') && (!alpha || f.alpha));
  // the plan's top resolution wins over what was picked
  useEffect(() => {
    if (height > Math.min(cap, devCap)) setHeight(Math.min(cap, devCap));
  }, [cap, devCap, height]);

  // output size: keep the project's shape, the short side is `height`
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const size = aw >= ah ? { width: even((height * aw) / ah), height: even(height) } : { width: even(height), height: even((height * ah) / aw) };
  const gifSize = useMemo(() => {
    const k = Math.min(1, 480 / Math.max(size.width, size.height));
    return { width: even(size.width * k), height: even(size.height * k) };
  }, [size.width, size.height]);
  const outSize = fmt.kind === 'gif' ? gifSize : size;
  const outFps = fmt.kind === 'gif' ? Math.min(fps, 15) : fps;
  // codecs this container offers, and which of them this browser can encode at this size
  const codecs = (VIDEO_CODECS[fmt.id] || []).filter(([c]) => !alpha || ALPHA_CODECS.includes(c));
  useEffect(() => {
    let live = true;
    Promise.all(codecs.map(([c]) => canEncodeVideo(c, { width: outSize.width, height: outSize.height }).catch(() => false)))
      .then((ok) => live && setCodecOk(Object.fromEntries(codecs.map(([c], i) => [c, ok[i]]))));
    return () => (live = false);
  }, [fmt.id, alpha, outSize.width, outSize.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const vcodec = codecs.find(([c]) => c === codec && codecOk[c] !== false)?.[0] || codecs.find(([c]) => codecOk[c] !== false)?.[0] || codecs[0]?.[0];
  const hasAudio = content === 'all' && fmt.kind !== 'gif' && fmt.id !== 'wav';
  const aKbps = hasAudio ? audioKbps : 0;
  const wa = doc.workArea?.end > doc.workArea?.start ? doc.workArea : null;
  const span = range === 'all' || (range === 'work' && !wa) ? [0, total] : range === 'work' ? [wa.start, Math.min(total, wa.end)] : [from, to];
  const length = Math.max(0, span[1] - span[0]);
  const suggested = Math.round(suggestedBitrate(outSize.width, outSize.height, fps) * QUALITY_PRESETS[quality] * (CODEC_EFFICIENCY[vcodec] || 1) * 10) / 10;
  const mbps = fmt.prores ? proresBitrate(fmt.prores, outSize.width, outSize.height, outFps) : sizeMode === 'size' ? bitrateForSize(targetMb, length, aKbps) : sizeMode === 'bitrate' ? bitrate : suggested;
  const blocky = fmt.kind === 'video' && !fmt.prores && bitsPerPixel(mbps / (CODEC_EFFICIENCY[vcodec] || 1), outSize.width, outSize.height, outFps) < BLOCKY_BPP;
  // a smaller frame that the same bitrate covers cleanly
  const betterHeight = blocky ? RESOLUTIONS.map(([v]) => v).filter((v) => v < height).reverse().find((v) => bitsPerPixel(mbps / (CODEC_EFFICIENCY[vcodec] || 1), (outSize.width * v) / height, v * (outSize.height / height), outFps) >= BLOCKY_BPP) : null;
  const estimateMb = fmt.kind === 'video' ? ((mbps + aKbps / 1000) * length) / 8 : fmt.kind === 'audio' ? ((fmt.id === 'wav' ? 1411 : audioKbps) * length) / 8000 : null;
  const task = running && tasks.find((x) => x.id === running.id);
  const blocked = limits?.allowed === false;
  const canExport = !!limits && !blocked && length > 0 && !!name.trim();

  // any hand change makes it a custom setting
  const custom = (fn) => (v) => {
    setPreset('custom');
    fn(v);
  };

  const applyPreset = async (id) => {
    if (id === 'custom') return setPreset('custom');
    const p = PLATFORM_PRESETS.find((x) => x.id === id);
    if (!p) return;
    // presets that keep the project's shape (master, GIF)
    if (!p.aspect) {
      const short = Math.min(full.width, full.height);
      setHeight(Math.min(cap, p.height || short));
      const f = p.fps || doc.settings.fps;
      setFps(f);
      setFormat(p.format);
      setCodec('avc');
      if (p.bitrate === 'master') {
        // about 3x what a delivery file needs: an intermediate to grade, archive or re-edit
        setSizeMode('bitrate');
        setBitrate(Math.min(80, Math.round(suggestedBitrate(full.width, full.height, f) * 3)));
        setAudioKbps(320);
      }
      setContent('all');
      setBackground('project');
      return setPreset(id);
    }
    if (p.aspect !== doc.settings.aspect && await askConfirm({ title: `Switch the project to ${p.aspect}?`, message: `${p.name} videos are ${p.aspect}. Tip: AI tools → Auto reframe keeps the subject in frame.`, confirmLabel: `Use ${p.aspect}`, cancelLabel: `Keep ${aspectLabel(doc.settings)}` })) {
      S().commit((d) => setAspect(d.settings, p.aspect));
    }
    const [x, y] = ASPECTS[p.aspect];
    setHeight(Math.min(cap, x >= y ? p.height : Math.round((p.height * x) / y)));
    setFps(p.fps);
    setFormat(p.format);
    setCodec('avc');
    setSizeMode('bitrate');
    setBitrate(p.bitrate);
    setContent('all');
    setBackground('project');
    setPreset(id);
  };

  const proOnly = () => S().notify('Transparent, green-screen and captions-only exports come with the Lite plan and up', 'error');
  const pickContent = (v) => {
    if (v !== 'all' && !limits?.transparentExport) return proOnly();
    setPreset('custom');
    setContent(v);
  };
  const pickBackground = (v) => {
    if (v !== 'project' && !limits?.transparentExport) return proOnly();
    setPreset('custom');
    setBackground(v);
    if (v === 'transparent' && !EXPORT_FORMATS.find((f) => f.id === format)?.alpha) setFormat('webm');
  };

  const go = () => {
    const fileName = `${safeName(name)}.${fmt.ext}`;
    const job = startExport({
      format: fmt.id, width: outSize.width, height: outSize.height, fps: outFps, bitrateMbps: mbps, from: span[0], to: span[1],
      watermark: limits?.watermark ? WATERMARK_TEXT : null,
      captionsOnly: content === 'captions',
      background,
      videoCodec: vcodec,
      audioKbps: hasAudio || fmt.id === 'mp3' ? audioKbps : undefined,
      // aiming small: spread keyframes out, they are the biggest frames
      keyFrameInterval: sizeMode === 'size' || quality === 'small' ? 5 : 2,
    }, fileName);
    setRunning({ ...job, fileName, started: Date.now() });
    job.promise.then(() => setRunning(null));
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !running && canExport) go();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // an export that is running goes on; back only puts this window away
  useBack(!queueOpen, onClose);

  const progress = task?.progress || 0;
  const elapsed = running ? (Date.now() - running.started) / 1000 : 0;
  const remaining = progress > 0.03 ? (elapsed * (1 - progress)) / progress : null;

  const summary = [
    ['Format', fmt.kind === 'video'
      ? [fmt.ext.toUpperCase(), `${fmt.prores ? (fmt.id === 'prores422' ? 'ProRes 422 HQ' : 'ProRes 4444') : codecs.find(([c]) => c === vcodec)?.[1] || ''}${alpha ? ' with alpha' : ''}`, hasAudio && (fmt.prores ? 'PCM' : AUDIO_NAME[fmt.id])].filter(Boolean).join(' · ')
      : fmt.kind === 'gif' ? `GIF${alpha ? ' · transparent' : ''}` : AUDIO_NAME[fmt.id]],
    fmt.kind !== 'audio' && ['Resolution', `${outSize.width} × ${outSize.height}`],
    fmt.kind !== 'audio' && ['Frame rate', `${fpsLabel(outFps)} fps`],
    fmt.kind === 'video' && ['Bitrate', `${fmt.prores ? '~' : ''}${mbps} Mbps${hasAudio && !fmt.prores ? ` + ${audioKbps} kbps audio` : ''}`],
    fmt.id === 'mp3' && ['Bitrate', `${audioKbps} kbps`],
    background !== 'project' && ['Background', alpha ? 'Transparent' : 'Green #00FF00'],
    ['Duration', formatTime(length, doc.settings.fps, false)],
    estimateMb != null && ['Estimated size', `~${fmtSize(estimateMb)}`],
    limits?.watermark && ['Watermark', 'Framity (Free plan)'],
  ].filter(Boolean);

  // PNG sequences, Lottie and batches go through the Render Queue (Ctrl+M), opened from here
  if (queueOpen) return <RenderQueue onClose={() => setQueueOpen(false)} />;

  return (
    <div className="st-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-xp" role="dialog" aria-label={t('Export')}>
        <header className="st-xp-head">
          <div className="min-w-0">
            <h2>{running ? t('Exporting') : t('Export')}</h2>
            <p>{doc.name}</p>
            {ended && <p style={{ color: '#ffd148' }}>The offer in this video ended on {new Date(`${ended}T12:00`).toLocaleDateString([], { day: 'numeric', month: 'long' })}. Change it before you post.</p>}
          </div>
          <Btn variant="ghost" icon size="sm" onClick={onClose} title="Close (Esc)"><X className="w-4 h-4" /></Btn>
        </header>

        <div className="st-xp-body">
          {/* left: what comes out */}
          <aside className="st-xp-side">
            <div className="st-xp-stage">
              <div className={`st-xp-frame ${background !== 'project' ? `out-${background}` : ''}`} style={{ aspectRatio: `${aw} / ${ah}` }}>
                {content === 'all' && still && <img src={still} alt="" style={background !== 'project' ? { opacity: 0.55 } : undefined} />}
                {content === 'all' && !still && <Film className="w-6 h-6 opacity-30" />}
                {content === 'captions' && <span className="st-xp-capdemo">Captions only</span>}
                {content === 'all' && background !== 'project' && <span className="st-xp-capdemo absolute">{alpha ? 'No background' : 'Background → green'}</span>}
                {limits?.watermark && <span className="st-xp-wm">{WATERMARK_TEXT}</span>}
                {running && (
                  <div className="st-xp-veil">
                    <span>{Math.round(progress * 100)}%</span>
                  </div>
                )}
              </div>
            </div>
            <dl className="st-xp-summary">
              {summary.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </aside>

          {/* right: settings, or progress while it runs */}
          <div className="st-xp-main">
            {running ? (
              <div className="st-xp-progress">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="st-xp-pct">{Math.round(progress * 100)}<small>%</small></span>
                  <span className="st-xp-eta">{remaining != null ? `About ${fmtClock(remaining)} left` : 'Starting…'}</span>
                </div>
                <div className="st-xp-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                <div className="st-xp-pmeta">
                  <span className="flex items-center gap-1.5 min-w-0"><Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /><span className="truncate">{task?.detail || 'Preparing'}</span></span>
                  <span className="tabular-nums shrink-0">{fmtClock(elapsed)} elapsed</span>
                </div>
                <div className="st-xp-file">
                  <FileVideo className="w-4 h-4 shrink-0" />
                  <span className="truncate flex-1">{running.fileName}</span>
                  <InfoTip>Encoding runs on this device. You can close this window and keep editing; the status bar shows progress and the file downloads when it is done.</InfoTip>
                </div>
              </div>
            ) : (
              <>
                <section className="st-xp-sec">
                  <div className="st-xp-sech">Preset</div>
                  <div className="st-xp-presets">
                    {[['custom', 'Custom', null], ...PLATFORM_PRESETS.map((p) => [p.id, p.name, p.aspect || aspectLabel(doc.settings)])].map(([id, label, aspect]) => (
                      <button key={id} type="button" className="st-xp-chip" aria-pressed={preset === id} onClick={() => applyPreset(id)}>
                        {label}
                        {aspect && <span>{aspect}</span>}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="st-xp-sec">
                  <div className="st-xp-sech">File</div>
                  <Field label="Name">
                    <div className="st-xp-name">
                      <input className="st-input" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} aria-label="File name" />
                      <span>.{fmt.ext}</span>
                    </div>
                  </Field>
                  <Field label="Content">
                    <Seg label="Content" value={content} onChange={pickContent} options={CONTENTS.map(([v, l]) => [v, l, { locked: v !== 'all' && !limits?.transparentExport, title: v === 'all' ? 'The whole edit' : 'Only the captions, to lay over footage in another editor' }])} />
                  </Field>
                  <Field
                    label="Background"
                    info="Transparent keeps every spot no clip covers see-through, and so are subjects cut out with AI background removal. Video clips that fill the frame stay solid."
                    hint={alpha ? 'Transparent video is saved as ProRes 4444 (for Premiere, Resolve, After Effects and Final Cut), WebM (small, for browsers and CapCut) or GIF.' : null}
                  >
                    <Seg label="Background" value={background} onChange={pickBackground} options={BACKGROUNDS.map(([v, l]) => [v, l, { locked: v !== 'project' && !limits?.transparentExport, title: v === 'project' ? 'The project background colour' : v === 'transparent' ? 'See-through background (alpha channel)' : 'Pure green, to key out in another editor' }])} />
                  </Field>
                  <Field label={t('Format')}>
                    <Select value={fmt.id} onChange={custom(setFormat)} options={formats.map((f) => [f.id, f.label])} />
                  </Field>
                  {fmt.kind === 'video' && codecs.length > 1 && (
                    <Field label="Codec" info="H.264 plays everywhere. HEVC and AV1 make files about 40-50% smaller at the same quality, but older phones, TVs and some editors can't open them.">
                      <Seg label="Codec" value={vcodec} onChange={custom(setCodec)} options={codecs.map(([c, l]) => [c, l, { disabled: codecOk[c] === false, title: codecOk[c] === false ? 'This browser cannot encode it at this size' : c === 'avc' || c === 'vp9' ? 'Plays everywhere' : 'Smaller file, newer players only' }])} />
                    </Field>
                  )}
                </section>

                {fmt.kind !== 'audio' && (
                  <section className="st-xp-sec">
                    <div className="st-xp-sech">Video</div>
                    <Field label={t('Resolution')} info={fmt.kind === 'gif' ? `GIFs are capped at 480 px and ${outFps} fps.` : null}>
                      <Seg label="Resolution" value={height} onChange={(v) => (v > cap ? S().notify(`Your plan exports up to ${limits?.maxResolution || `${cap}p`}. Upgrade for higher resolutions.`, 'error') : v > devCap ? S().notify(`This device exports up to ${deviceCanvasMax()} px a side`, 'error') : custom(setHeight)(v))} options={resolutions.map(([v, l]) => [v, l, { locked: v > cap || v > devCap, title: v > cap ? 'Not on your plan' : v > devCap ? 'Too large for this device' : `${l} output` }])} />
                    </Field>
                    <Field label={t('Frame rate')}>
                      <Seg label="Frame rate" value={fps} onChange={custom(setFps)} options={[...new Set([...FRAME_RATES, doc.settings.fps])].sort((a, b) => a - b).map((f) => [f, fpsLabel(f)])} />
                    </Field>
                  </section>
                )}

                {fmt.prores && <p className="st-xp-hint">ProRes keeps nearly all of the picture, for more editing in another app. Files are large: about {fmtSize(estimateMb)} here.</p>}
                {((fmt.kind === 'video' && !fmt.prores) || fmt.id === 'mp3') && (
                  <section className="st-xp-sec">
                    <div className="st-xp-sech">Quality &amp; size</div>
                    {fmt.kind === 'video' && (
                      <>
                        <Field label="Set by">
                          <Seg label="Set quality by" value={sizeMode} onChange={(v) => (setPreset('custom'), v === 'bitrate' && setBitrate(mbps), setSizeMode(v))} options={SIZE_MODES} />
                        </Field>
                        {sizeMode === 'quality' && (
                          <Field label={t('Quality')} hint={quality === 'small' ? 'Smallest file that still looks fine on a phone. Keyframes are spaced out to save space.' : null}>
                            <Seg label="Quality" value={quality} onChange={custom(setQuality)} options={QUALITIES} />
                          </Field>
                        )}
                        {sizeMode === 'size' && (
                          <Field label="Target size" hint={<>The video bitrate is worked out from the length ({formatTime(length, doc.settings.fps, false)}): {mbps} Mbps. The file lands close to it, usually a little under.</>}>
                            <div className="st-xp-rate">
                              <NumberBox value={targetMb} suffix=" MB" width={92} onChange={(v) => custom(setTargetMb)(Math.max(0.5, Math.min(4000, v)))} />
                              {SIZE_TARGETS.map(([mb, l, where]) => (
                                <button key={mb} type="button" className="st-xp-chip" aria-pressed={targetMb === mb} title={where ? `${where} upload limit` : undefined} onClick={() => custom(setTargetMb)(mb)}>
                                  {l}
                                  {where && <span>{where}</span>}
                                </button>
                              ))}
                            </div>
                          </Field>
                        )}
                        {sizeMode === 'bitrate' && (
                          <Field label={t('Bitrate')}>
                            <div className="st-xp-rate">
                              <input type="range" className="st-range flex-1" min={0.1} max={80} step={0.1} value={bitrate} onChange={(e) => custom(setBitrate)(Number(e.target.value))} aria-label="Bitrate" />
                              <NumberBox value={bitrate} suffix=" Mbps" width={92} onChange={(v) => custom(setBitrate)(Math.max(0.1, Math.min(80, v)))} />
                            </div>
                          </Field>
                        )}
                        {blocky && (
                          <p className="st-xp-hint flex items-start gap-1.5" style={{ color: 'var(--s-warn, #f5a524)' }}>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                            <span>
                              {mbps} Mbps is thin for {outSize.width} × {outSize.height} at {fpsLabel(outFps)} fps, so the picture may look blocky.
                              {betterHeight && <> <button type="button" className="underline" onClick={() => custom(setHeight)(betterHeight)}>Use {RESOLUTIONS.find(([v]) => v === betterHeight)[1]}</button></>}
                              {outFps > 30 && <> <button type="button" className="underline" onClick={() => custom(setFps)(30)}>Use 30 fps</button></>}
                              {vcodec === 'avc' && codecOk.hevc && <> <button type="button" className="underline" onClick={() => custom(setCodec)('hevc')}>Use HEVC</button></>}
                            </span>
                          </p>
                        )}
                      </>
                    )}
                    {(hasAudio || fmt.id === 'mp3') && (
                      <Field label="Audio" info="128 kbps is plenty for speech. Use 192 or 320 for music.">
                        <Seg label="Audio bitrate" value={audioKbps} onChange={custom(setAudioKbps)} options={AUDIO_RATES.map((k) => [k, `${k} kbps`])} />
                      </Field>
                    )}
                  </section>
                )}

                {content !== 'captions' && gpuOnly.length > 0 && !gpu.on && (
                  <p className="st-xp-hint flex items-start gap-1.5" style={{ color: 'var(--s-warn, #f5a524)' }}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                    <span>
                      {gpuOnly.join(', ')} {gpuOnly.length > 1 ? 'need' : 'needs'} WebGPU, which isn't drawing here{gpu.reason ? ` (${gpu.reason})` : ''}.
                      {' '}In this export {gpuOnly.length > 1 ? 'they leave their layers' : 'it leaves its layer'} unchanged.
                      {' '}{/WebGL picked/.test(gpu.reason) ? 'Pick WebGPU there to draw them.' : 'Pick WebGPU in View › Graphics engine, or export in Chrome or Edge.'}
                    </span>
                  </p>
                )}

                <section className="st-xp-sec">
                  <div className="st-xp-sech">Range</div>
                  <Field label="Export">
                    <Seg label="Range" value={range} onChange={setRange} options={[['all', `Whole timeline · ${formatTime(total, doc.settings.fps, false)}`], ...(wa ? [['work', `In → Out · ${formatTime(wa.end - wa.start, doc.settings.fps, false)}`]] : []), ['custom', 'In to out']]} />
                  </Field>
                  {range === 'custom' && (
                    <Field label="In / out">
                      <div className="st-xp-inout">
                        <NumberBox value={Math.round(from * 100) / 100} suffix="s" width={84} onChange={(v) => setFrom(Math.max(0, Math.min(v, to - 0.1)))} />
                        <span className="opacity-40">→</span>
                        <NumberBox value={Math.round(to * 100) / 100} suffix="s" width={84} onChange={(v) => setTo(Math.min(total, Math.max(v, from + 0.1)))} />
                        <Btn size="sm" variant="ghost" onClick={() => setFrom(Math.max(0, Math.min(time, to - 0.1)))} title="Start at the playhead">In at playhead</Btn>
                        <Btn size="sm" variant="ghost" onClick={() => setTo(Math.min(total, Math.max(time, from + 0.1)))} title="End at the playhead">Out at playhead</Btn>
                      </div>
                    </Field>
                  )}
                </section>
              </>
            )}
          </div>
        </div>

        <footer className="st-xp-foot">
          <div className="st-xp-plan">
            <PlanNote limits={limits} />
          </div>
          {running ? (
            <>
              <Btn onClick={() => {
                // ask once, so we can tell you when it's done while you work elsewhere
                requestNotifications();
                onClose();
              }} title="Keep editing while it exports; you'll get a notification when it's done"><Minimize2 className="w-3.5 h-3.5" />{t('Run in background')}</Btn>
              <Btn variant="danger" onClick={() => running.cancel()}>{t('Cancel')} export</Btn>
            </>
          ) : (
            <>
              <Btn variant="ghost" onClick={() => setQueueOpen(true)} title="Render Queue (Ctrl+M): PNG sequences, Lottie JSON, and several compositions or ranges in one batch">
                <ListOrdered className="w-3.5 h-3.5" />Render Queue{rqCount ? ` (${rqCount})` : ''}
              </Btn>
              <Btn onClick={onClose}>{t('Cancel')}</Btn>
              <Btn variant="primary" className="st-xp-go" onClick={go} disabled={!canExport} title="Export (Ctrl+Enter)"><Download className="w-3.5 h-3.5" />{t('Export')}</Btn>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

function PlanNote({ limits }) {
  if (!limits) return <span className="st-xp-plantext"><Loader2 className="w-3 h-3 animate-spin" />Checking your plan…</span>;
  if (limits.allowed === false) return <span className="st-xp-plantext danger"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />{limits.reason} <a href="/pricing">See plans</a></span>;
  const notes = [];
  if (limits.watermark) notes.push('watermark');
  if (limits.maxResolution !== 'original') notes.push(`up to ${limits.maxResolution}`);
  if (!notes.length) return null;
  return (
    <span className="st-xp-plantext">
      <span className="st-xp-plantag">{limits.signedIn === false ? 'Free' : limits.planName || 'Plan'}</span>
      {notes.join(' · ')}
      <a href="/pricing">Upgrade</a>
    </span>
  );
}

export function ShortcutsDialog({ onClose }) {
  const t = useT();
  const [tab, setTab] = useState('list');
  return (
    <Modal title={t('Keyboard shortcuts')} onClose={onClose} width={680}>
      <div className="mb-3">
        <Tabs tabs={[['list', 'All shortcuts'], ['edit', 'Customize']]} value={tab} onChange={setTab} />
      </div>
      {tab === 'edit' ? (
        <ShortcutEditor />
      ) : (
        <div className="grid sm:grid-cols-2 gap-x-6">
          {SHORTCUTS.map(([group, list]) => (
            <div key={group} className="mb-3">
              <div className="st-label uppercase tracking-wider mb-1">{group}</div>
              {list.map(([keys, label]) => (
                <div key={keys} className="flex justify-between gap-3 py-0.5">
                  <span>{label}</span>
                  <kbd className="font-mono text-[11px] px-1.5 rounded" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>{keys}</kbd>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

const TOUR = [
  { target: '[data-tour="rail"]', title: 'Your toolbox', body: 'Media, audio, text, stickers, effects, transitions, captions, recording, AI tools and templates live here.' },
  { target: '[data-tour="left"]', title: 'Import media', body: 'Drag video, audio, images, GIFs or Lottie files here (or anywhere on the timeline). Double-click an item to add it at the playhead.' },
  { target: '[data-tour="preview"]', title: 'Preview', body: 'Click an element to select it, drag to move, use the corners to scale and the round handle to rotate. The buttons below are for playback, guides, zoom and full screen.' },
  { target: '[data-tour="inspector"]', panel: 'properties', title: 'Properties', body: 'The settings of the selected clip: size and position, speed, colour, sound, text. The ◇ beside a slider adds a keyframe. Effects and masks are in Effect Controls.' },
  { target: '[data-tour="timeline"], .dk-group[data-panel="timeline"]', title: 'Timeline', body: 'Drag clips to move them, drag their edges to trim. S splits (in Basic), Delete removes, right-click for more. Ctrl + scroll zooms.' },
  { target: '[data-tour="export"]', title: 'Export', body: 'MP4, WebM, MOV, GIF or audio only, with presets for YouTube, Reels and TikTok. Exports run in the background. Press ? any time for shortcuts.' },
];

/** The desktop docking layout: menus and panels instead of the tool rail. */
const PRO_TOUR = [
  { target: '.dk-menus', title: 'Menus', body: 'Every tool and action is in these menus. Window opens any panel: effects, libraries, captions, scopes, audio mixer, AI tools and more. Ctrl + K searches all of them.' },
  { target: '.dk-group[data-panel="project"]', panel: 'project', title: 'Import media', body: 'Drag video, audio, images, GIFs or Lottie files into the Project panel (or onto the timeline). Double-click an item to add it at the playhead.' },
  ...TOUR.slice(2, 5),
  { target: '.dk-ws', title: 'Workspaces', body: 'Drag a panel by its tab to dock it somewhere else. Pick a ready-made layout here or save your own. ` makes the panel under the pointer full size.' },
  { target: '.sp', panel: 'sound', title: 'Sound', body: 'Turn text into a voice, or record your own. Add music that fits the length of the video, and sound effects.' },
  TOUR[5],
];

export function Tour({ pro = false, onDone }) {
  const t = useT();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const steps = pro ? PRO_TOUR : TOUR;
  const step = steps[i];
  useEffect(() => {
    const update = () => {
      const el = document.querySelector(step.target);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    // its tab is behind another one: bring it forward (a panel this workspace doesn't have is only described)
    const mode = S().prefs.editorMode === 'advanced' ? 'advanced' : 'basic';
    if (pro && step.panel && !document.querySelector(step.target) && allPanels(currentLayout(mode).tree).includes(step.panel)) S().showPanel(step.panel);
    update();
    const later = setTimeout(update, 120);
    window.addEventListener('resize', update);
    return () => (clearTimeout(later), window.removeEventListener('resize', update));
  }, [step, pro]);
  const pos = rect
    // beside the panel: on its left when there is no room on its right
    ? { left: Math.min(window.innerWidth - 320, Math.max(12, rect.width > 500 ? rect.left + rect.width / 2 - 150 : rect.right + 320 > window.innerWidth && rect.left > 330 ? rect.left - 316 : rect.right + 12)), top: Math.min(window.innerHeight - 200, Math.max(12, rect.width > 500 ? rect.top - 170 : rect.top + 12)) }
    : { left: '50%', top: '40%' };
  return (
    <>
      {rect && <div className="st-tour-hole" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} />}
      <div className="st-tour" style={pos}>
        <div className="st-label mb-1">{i + 1} / {steps.length}</div>
        <div className="font-semibold text-[14px] mb-1">{step.title}</div>
        <p className="mb-3" style={{ color: 'var(--s-dim)' }}>{step.body}</p>
        <div className="flex gap-1 justify-end">
          <Btn size="sm" variant="ghost" onClick={onDone}>{t('Skip tour')}</Btn>
          {i > 0 && <Btn size="sm" onClick={() => setI(i - 1)}>{t('Back')}</Btn>}
          <Btn size="sm" variant="primary" onClick={() => (i < steps.length - 1 ? setI(i + 1) : onDone())}>{i < steps.length - 1 ? t('Next') : t('Done')}</Btn>
        </div>
      </div>
    </>
  );
}

const fmtBytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/** Save the whole project as one .framity file on this device. */
export function SaveProjectDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const [plan, setPlan] = useState(null);
  const [withMedia, setWithMedia] = useState(true);
  const [state, setState] = useState({ step: 'idle' }); // idle | saving | done | error
  const controller = useRef(null);
  useEffect(() => {
    planProjectFile(S().doc).then(setPlan).catch(() => setPlan({ files: [], missing: [], bytes: 0 }));
  }, []);
  const folder = safeFileName(doc.name);
  const fileName = `${folder}${PROJECT_EXT}`;

  const save = async () => {
    // the save dialog has to open right after the click, before the slow part
    const target = await chooseSaveTarget(fileName);
    if (!target) return;
    controller.current = new AbortController();
    setState({ step: 'saving', progress: 0, label: 'Preparing' });
    try {
      if (S().dirty) await S().save();
      const { blob } = await buildProjectFile(S().doc, {
        withMedia,
        signal: controller.current.signal,
        onProgress: (p) => setState({ step: 'saving', progress: p * 0.9, label: 'Packing files' }),
      });
      setState({ step: 'saving', progress: 0.95, label: 'Writing file' });
      const out = await target.write(blob);
      setState({ step: 'done', name: out?.name || target.name, size: blob.size });
    } catch (e) {
      if (e.name === 'AbortError') return setState({ step: 'idle' });
      setState({ step: 'error', message: e.message });
    }
  };

  const busy = state.step === 'saving';
  const footer =
    state.step === 'done' ? (
      <Btn variant="primary" onClick={onClose}>Done</Btn>
    ) : (
      <>
        <Btn onClick={() => (busy ? controller.current?.abort() : onClose())}>{busy ? 'Stop' : 'Cancel'}</Btn>
        <Btn variant="primary" onClick={save} disabled={busy || !plan}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDriveDownload className="w-3.5 h-3.5" />}Save {PROJECT_EXT}
        </Btn>
      </>
    );

  return (
    <Modal title="Save project to device" onClose={busy ? undefined : onClose} width={480} footer={footer}>
      {state.step === 'done' ? (
        <div className="st-pf-done">
          <span className="st-pf-ok"><Check className="w-5 h-5" /></span>
          <p className="font-semibold text-[14px]">Saved {state.name}</p>
          <p className="st-label">{fmtBytes(state.size)}. Open it again from Home → Open project file, on this or any other device.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="st-pf-file">
            <span className="st-pf-icon"><Package className="w-5 h-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[13px] truncate">{fileName}</div>
              <div className="st-label truncate">
                Folder “{folder}” · {plan ? `${plan.files.length} file${plan.files.length === 1 ? '' : 's'}` : 'Checking files…'}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="What to include">
            <label className="st-pf-opt" data-on={withMedia || undefined}>
              <input type="radio" name="pf-media" checked={withMedia} onChange={() => setWithMedia(true)} disabled={busy} />
              <span className="min-w-0 flex-1">
                <span className="flex justify-between items-center gap-2"><span className="font-medium inline-flex items-center gap-1">Project and media<InfoTip>Videos, audio, images and fonts. Opens ready to edit anywhere.</InfoTip></span><span className="st-label tabular-nums">{plan ? fmtBytes(plan.bytes) : '…'}</span></span>
              </span>
            </label>
            <label className="st-pf-opt" data-on={!withMedia || undefined}>
              <input type="radio" name="pf-media" checked={!withMedia} onChange={() => setWithMedia(false)} disabled={busy} />
              <span className="min-w-0 flex-1">
                <span className="flex justify-between items-center gap-2"><span className="font-medium inline-flex items-center gap-1">Edit only<InfoTip>The timeline, text, captions and settings. Media has to be added again.</InfoTip></span><span className="st-label">Under 1 MB</span></span>
              </span>
            </label>
          </div>

          {withMedia && plan?.missing.length > 0 && (
            <p className="st-pf-warn">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
              <span>{plan.missing.length} file{plan.missing.length === 1 ? ' is' : 's are'} not on this device and won’t be included: {plan.missing.slice(0, 3).join(', ')}{plan.missing.length > 3 ? '…' : ''}</span>
            </p>
          )}
          {state.step === 'error' && <p className="st-pf-warn danger"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /><span>{state.message}</span></p>}

          {busy && (
            <div>
              <div className="flex justify-between st-label mb-1.5"><span>{state.label}…</span><span className="tabular-nums">{Math.round(state.progress * 100)}%</span></div>
              <div className="st-xp-bar"><div style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
