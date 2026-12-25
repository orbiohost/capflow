'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Crosshair, Crop, Film, ImageMinus, Mic2, Music2, ScanFace, Scissors, Sparkles, Speech, Wand2, Waves, Zap, ZoomIn } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { clipEnd, frameSize, makeClip, newProject, setAspect, uid, valueAt } from '../../model';
import * as ops from '../../ops';
import { edit, runTask, selectedClip } from '../../actions';
import { getAudioBuffer, getImage } from '../../media';
import { detectBeats } from '../../engine/audio';
import { analyzeShake, autoColor, detectScenes, loadSegmenter, scoreHighlights, trackFaces, trackObject } from '../../engine/ai';
import { getPlayer } from '../../engine/player';
import { db } from '../../db';
import { FILLER_WORDS } from '../../subtitles';
import { timelineSegments } from '../../captions';
import { silentRanges } from '../../engine/silence';
import { CUTOUT_MINUTES } from '@framity/shared/studio/photoCutout';
import { useT } from '../../i18n';
import { autoZoomTask } from '../../saas';
import { PhotoCutoutButton } from '../PhotoCutoutButton';
import { Btn, InfoTip, Slider } from '../ui';

const S = () => useStudio.getState();

/** Selected clip of one of `kinds`, else the clip of that kind under the playhead. */
function targetClip(kinds) {
  const sel = selectedClip();
  if (sel && kinds.includes(sel.kind)) return sel;
  const { doc, time } = S();
  return doc.clips.find((c) => kinds.includes(c.kind) && time >= c.start && time < clipEnd(c)) || null;
}

const timelineAt = (clip, src) => clip.start + (src - clip.in) / clip.speed;
const srcRange = (clip) => [clip.in, clip.in + clip.duration * clip.speed];

/** One tool: icon, name, a short line, its action; options (if any) fold out underneath. */
function ToolRow({ icon: Icon, title, hint, info, action, children }) {
  const [open, setOpen] = useState(false);
  const foldable = !!children;
  return (
    <div className="st-ai-row" data-open={open || undefined}>
      <div className="st-ai-main">
        <button type="button" className="st-ai-info" onClick={() => foldable && setOpen(!open)} aria-expanded={foldable ? open : undefined} aria-disabled={!foldable || undefined} tabIndex={foldable ? 0 : -1}>
          <span className="st-ai-icon"><Icon className="w-4 h-4" /></span>
          <span className="flex-1 min-w-0">
            <span className="st-ai-title">
              {title}
              {(hint || info) && <InfoTip>{hint}{hint && info ? '. ' : ''}{info}</InfoTip>}
              {foldable && <ChevronDown className="st-ai-chev w-3 h-3" />}
            </span>
          </span>
        </button>
        {action}
      </div>
      {foldable && open && <div className="st-ai-opts">{children}</div>}
    </div>
  );
}

function Group({ title, info, children }) {
  return (
    <div className="st-ai-group">
      <div className="st-ai-group-title flex items-center gap-1">{title}{info && <InfoTip>{info}</InfoTip>}</div>
      {children}
    </div>
  );
}

function Chips({ value, options, onChange }) {
  return (
    <div className="flex gap-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" className="st-chip !h-6 !px-2.5 flex-1" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** The single AI tools. (Writing what should change is the Assistant's own panel: Assistant.jsx.) */
export function AiPanel({ openTab }) {
  return <div className="st-scroll h-full"><AiTools openTab={openTab} /></div>;
}

function AiTools({ openTab }) {
  const t = useT();
  const router = useRouter();
  const [silenceDb, setSilenceDb] = useState(-38);
  const [silenceMin, setSilenceMin] = useState(0.6);
  const [fillers, setFillers] = useState(FILLER_WORDS.join(', '));
  const [reframeTo, setReframeTo] = useState('9:16');
  const [highlightLen, setHighlightLen] = useState(30);
  const [zoomTo, setZoomTo] = useState(1.8);

  const needClip = (kinds, what) => {
    const c = targetClip(kinds);
    if (!c) S().notify(`Select ${what} (or put the playhead over one)`, 'error');
    return c;
  };

  const removeSilence = () => {
    const clips = S().selection.length
      ? S().doc.clips.filter((c) => S().selection.includes(c.id) && ['video', 'audio'].includes(c.kind))
      : S().doc.clips.filter((c) => S().doc.tracks.find((x) => x.id === c.trackId)?.main && c.kind === 'video');
    if (!clips.length) return S().notify('Select clips with speech (or put them on the main track)', 'error');
    runTask(t('Remove silence'), async (progress) => {
      const ranges = await silentRanges(clips, { db: silenceDb, min: silenceMin, onProgress: progress });
      if (!ranges.length) return S().notify('No silent parts found at this threshold');
      const total = ranges.reduce((acc, [x, y]) => acc + y - x, 0);
      S().commit((d) => ops.cutRanges(d, ranges));
      S().notify(`Removed ${ranges.length} silent parts (${total.toFixed(1)} s)`);
    });
  };

  const removeFillers = () => {
    const list = new Set(fillers.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean));
    const ranges = [];
    const lines = timelineSegments(S().doc);
    for (const s of lines) {
      for (const w of s.words || []) {
        if (list.has(w.word.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, ''))) ranges.push([w.start - 0.02, w.end + 0.02]);
      }
    }
    if (!lines.some((s) => s.words?.length)) return S().notify('Run Auto captions first: filler words are found from the word timings', 'error');
    if (!ranges.length) return S().notify('No filler words found');
    S().commit((d) => ops.cutRanges(d, ranges));
    S().notify(`Removed ${ranges.length} filler word${ranges.length > 1 ? 's' : ''}`);
  };

  const cutout = async () => {
    const c = needClip(['video', 'image', 'gif'], 'a video or image');
    if (!c) return;
    S().commit((d) => (d.clips.find((x) => x.id === c.id).cutout = !c.cutout));
    if (!c.cutout) {
      await runTask('Loading background removal model', async () => {
        await loadSegmenter();
        getPlayer()?.invalidate();
      });
    }
  };

  const reframe = () => {
    const clips = S().selection.length
      ? S().doc.clips.filter((c) => S().selection.includes(c.id) && c.kind === 'video')
      : S().doc.clips.filter((c) => c.kind === 'video' && S().doc.tracks.find((x) => x.id === c.trackId)?.main);
    if (!clips.length) return S().notify('Select video clips to reframe', 'error');
    runTask(t('Auto reframe'), async (progress) => {
      S().commit((d) => setAspect(d.settings, reframeTo));
      const { width: W, height: H } = frameSize(S().doc.settings);
      let found = 0;
      for (const [i, clip] of clips.entries()) {
        const media = S().doc.media.find((m) => m.id === clip.mediaId);
        const [a, b] = srcRange(clip);
        const faces = await trackFaces(clip.mediaId, a, b, (p) => progress((i + p) / clips.length));
        const k = Math.max(W / media.width, H / media.height);
        const dw = media.width * k, dh = media.height * k;
        const maxX = Math.max(0, (dw - W) / 2 / W), maxY = Math.max(0, (dh - H) / 2 / H);
        let lastU = 0.5, lastV = 0.5;
        const pts = faces.map(([src, list]) => {
          if (list[0]) {
            found++;
            lastU = list[0].x + list[0].w / 2;
            lastV = list[0].y + list[0].h * 0.45;
          }
          return [(src - clip.in) / clip.speed, lastU, lastV];
        });
        // smooth the path so the camera doesn't jitter
        const smooth = pts.map((p, j) => {
          const win = pts.slice(Math.max(0, j - 3), j + 4);
          return [p[0], win.reduce((s, q) => s + q[1], 0) / win.length, win.reduce((s, q) => s + q[2], 0) / win.length];
        });
        S().commit((d) => {
          const c = d.clips.find((x) => x.id === clip.id);
          c.fit = 'cover';
          c.transform = { ...c.transform, scale: 1, scaleY: undefined };
          delete c.keyframes?.scaleY;
          const xs = [], ys = [];
          let prevX = null, prevY = null;
          for (const [lt, u, v] of smooth) {
            const x = Math.max(-maxX, Math.min(maxX, (-(u - 0.5) * dw) / W));
            const y = Math.max(-maxY, Math.min(maxY, (-(v - 0.5) * dh) / H));
            if (prevX === null || Math.abs(x - prevX) > 0.004) (xs.push({ t: lt, v: x, ease: 'easeInOut' }), (prevX = x));
            if (prevY === null || Math.abs(y - prevY) > 0.004) (ys.push({ t: lt, v: y, ease: 'easeInOut' }), (prevY = y));
          }
          if (xs.length) c.keyframes.x = xs;
          if (ys.length && maxY > 0) c.keyframes.y = ys;
        });
      }
      S().notify(found ? 'Reframed to follow the subject' : 'No faces found: clips were centre-cropped');
    });
  };

  const scenes = () => {
    const clip = needClip(['video'], 'a video clip');
    if (!clip) return;
    runTask(t('Scene detection'), async (progress) => {
      const [a, b] = srcRange(clip);
      const cuts = await detectScenes(clip.mediaId, a, b, progress);
      if (!cuts.length) return S().notify('No scene changes found');
      S().commit((d) => {
        for (const src of cuts) {
          const tt = timelineAt(clip, src);
          const piece = d.clips.find((c) => c.trackId === clip.trackId && c.mediaId === clip.mediaId && tt > c.start + 0.1 && tt < clipEnd(c) - 0.1);
          if (piece) ops.splitAt(d, tt, [piece.id]);
        }
      });
      S().notify(`Split into ${cuts.length + 1} scenes`);
    });
  };

  const stabilize = () => {
    const clip = needClip(['video'], 'a video clip');
    if (!clip) return;
    runTask(t('Stabilize'), async (progress) => {
      const [a, b] = srcRange(clip);
      const { offsets, zoom } = await analyzeShake(clip.mediaId, a, b, progress);
      const media = S().doc.media.find((m) => m.id === clip.mediaId);
      const { width: W, height: H } = frameSize(S().doc.settings);
      const k =
        clip.fit === 'cover' ? Math.max(W / media.width, H / media.height)
        : clip.fit === 'width' ? W / media.width
        : clip.fit === 'height' ? H / media.height
        : Math.min(W / media.width, H / media.height);
      S().commit((d) => {
        const c = d.clips.find((x) => x.id === clip.id);
        const base = { x: c.transform.x, y: c.transform.y };
        c.keyframes.x = offsets.filter((_, i) => i % 2 === 0).map(([src, dx]) => ({ t: (src - c.in) / c.speed, v: base.x + (dx * media.width * k * zoom) / W, ease: 'linear' }));
        c.keyframes.y = offsets.filter((_, i) => i % 2 === 0).map(([src, , dy]) => ({ t: (src - c.in) / c.speed, v: base.y + (dy * media.height * k * zoom) / H, ease: 'linear' }));
        if (c.transform.scaleY != null) c.transform.scaleY = Math.max(c.transform.scaleY, zoom);
        c.transform.scale = Math.max(c.transform.scale, zoom);
        delete c.keyframes.scale;
        delete c.keyframes.scaleY;
      });
      S().notify(`Stabilised (zoomed ${Math.round((zoom - 1) * 100)}% to hide the edges)`);
    });
  };

  const trackMotion = () => {
    const target = selectedClip();
    if (!target || !['text', 'sticker', 'shape', 'motion', 'image', 'gif', 'lottie'].includes(target.kind)) return S().notify('Select the text or sticker that should follow the object', 'error');
    const { doc, time } = S();
    const video = doc.clips.find((c) => c.kind === 'video' && time >= c.start && time < clipEnd(c) && c.id !== target.id);
    if (!video) return S().notify('Put the playhead over the video that contains the object', 'error');
    S().notify('Draw a box around the object on the preview');
    S().setCanvasTool({
      type: 'box',
      clipId: video.id,
      onDone: (box) =>
        runTask(t('Track motion'), async (progress) => {
          const t0 = video.in + (S().time - video.start) * video.speed;
          const points = await trackObject(video.mediaId, t0, srcRange(video)[1], box, progress);
          const player = getPlayer();
          const entry = player?.layout.find((e) => e.id === video.id);
          if (!entry || !points.length) throw new Error('Tracking failed: keep the video visible on the preview');
          const { width: PW, height: PH } = player.size();
          const c = video.crop;
          const toFrame = (u, v) => {
            const lx = entry.x0 + ((u - c.l) / (1 - c.l - c.r)) * (entry.x1 - entry.x0);
            const ly = entry.y0 + ((v - c.t) / (1 - c.t - c.b)) * (entry.y1 - entry.y0);
            const [X, Y] = toFrame(entry, lx, ly);
            return [(X - PW / 2) / PW, (Y - PH / 2) / PH];
          };
          const tgt = S().doc.clips.find((x) => x.id === target.id);
          const [fx0, fy0] = toFrame(points[0][1], points[0][2]);
          const lt0 = S().time - tgt.start;
          const offX = valueAt(tgt, 'x', lt0) - fx0, offY = valueAt(tgt, 'y', lt0) - fy0;
          S().commit((d) => {
            const c2 = d.clips.find((x) => x.id === target.id);
            const xs = [], ys = [];
            points.forEach(([src, u, v], i) => {
              if (i % 2) return;
              const lt = timelineAt(video, src) - c2.start;
              if (lt < 0 || lt > c2.duration) return;
              const [fx, fy] = toFrame(u, v);
              xs.push({ t: lt, v: fx + offX, ease: 'linear' });
              ys.push({ t: lt, v: fy + offY, ease: 'linear' });
            });
            if (xs.length) (c2.keyframes.x = xs), (c2.keyframes.y = ys);
          });
          S().notify(`Tracked ${points.length} frames`);
        }),
    });
  };

  const beats = (split) => {
    const clip = needClip(['audio', 'video'], 'a music clip');
    if (!clip) return;
    runTask(t('Detect beats'), async () => {
      const buf = await getAudioBuffer(clip.mediaId);
      if (!buf) throw new Error('No audio in this clip');
      const [a, b] = srcRange(clip);
      const times = detectBeats(buf).filter((s) => s >= a && s <= b).map((s) => timelineAt(clip, s));
      S().commit((d) => {
        for (const tt of times) d.markers.push({ id: uid('mk_'), time: tt, label: 'Beat', color: '#ffd60a' });
        if (split) {
          const main = d.tracks.find((x) => x.main);
          for (const tt of times) {
            const piece = d.clips.find((c) => c.trackId === main.id && tt > c.start + 0.15 && tt < clipEnd(c) - 0.15);
            if (piece) ops.splitAt(d, tt, [piece.id]);
          }
        }
      });
      S().notify(`${times.length} beats${split ? ' (main track cut on the beat)' : ''}`);
    });
  };

  const highlights = () => {
    const clip = needClip(['video'], 'a long video clip');
    if (!clip) return;
    runTask(t('Highlights reel'), async (progress) => {
      const media = S().doc.media.find((m) => m.id === clip.mediaId);
      const scores = await scoreHighlights(clip.mediaId, media.duration, await getAudioBuffer(clip.mediaId), progress);
      const win = 3;
      const windows = [];
      for (let s = 0; s + win <= scores.length; s++) windows.push([s, scores.slice(s, s + win).reduce((x, y) => x + y, 0)]);
      windows.sort((x, y) => y[1] - x[1]);
      const picked = [];
      for (const [s] of windows) {
        if (picked.length * win >= highlightLen) break;
        if (picked.every((p) => Math.abs(p - s) >= win)) picked.push(s);
      }
      picked.sort((x, y) => x - y);
      // a new project; its media points at the same stored file (no second copy)
      const doc = newProject({ name: `${media.name} highlights`, ...S().doc.settings });
      const id = uid('m_');
      await db.linkMedia(id, clip.mediaId);
      doc.media.push({ ...media, id });
      const main = doc.tracks.find((x) => x.main);
      let at = 0;
      picked.forEach((s, i) => {
        const c = makeClip('video', { mediaId: id, in: s, duration: win, start: at, trackId: main.id, name: `Highlight ${i + 1}`, fit: clip.fit });
        if (i) c.transitionIn = { type: 'dissolve', duration: 0.3 };
        doc.clips.push(c);
        at += win;
      });
      await db.saveProject(doc);
      S().notify(`Made a ${at}s highlights project`);
      router.push(`/studio/${doc.id}`);
    });
  };

  const autoColorClip = async () => {
    const clip = needClip(['video', 'image'], 'a video or image');
    if (!clip) return;
    let src = getPlayer()?.sourceFor(clip);
    if (!src && clip.kind === 'image') src = await getImage(clip.mediaId);
    if (!src) return S().notify('Move the playhead over the clip so its frame is visible', 'error');
    edit.updateClip(clip.id, (c) => Object.assign(c.color, autoColor(src, true)));
    S().notify('Auto enhance applied');
  };

  const blurFaces = () => {
    const clip = needClip(['video'], 'a video clip');
    if (!clip) return;
    S().select([clip.id]);
    S().setPref('showRight', true);
    S().notify('In the inspector, open Mask and choose Blur faces');
  };

  const run = (label, fn) => (
    <button type="button" className="st-btn sm st-ai-act" onClick={fn}>{label}</button>
  );

  return (
    <>
      <TargetLine />

      <Group title="Speech">
        <ToolRow icon={Mic2} title={t('Auto captions')} hint="Transcribe speech into captions" action={run('Open', () => openTab('captions'))} />
        <ToolRow icon={Scissors} title={t('Remove silence')} hint="Cut the pauses out of speech" info="Works on the selected clips, or the main track. Cuts ripple across tracks." action={run('Cut', removeSilence)}>
          <Slider label="Threshold" value={silenceDb} min={-60} max={-20} step={1} suffix=" dB" onChange={setSilenceDb} />
          <Slider label="Min length" value={silenceMin} min={0.2} max={3} step={0.1} suffix=" s" onChange={setSilenceMin} />
        </ToolRow>
        <ToolRow icon={Speech} title={t('Remove filler words')} hint="Um, uh, like… needs captions" action={run('Remove', removeFillers)}>
          <input className="st-input w-full" value={fillers} onChange={(e) => setFillers(e.target.value)} aria-label="Filler words, comma separated" />
        </ToolRow>
      </Group>

      <Group title="Video">
        <ToolRow icon={Sparkles} title={t('Remove background')} hint="Cut out the person" action={<CutoutButton onClick={cutout} />} />
        <ToolRow icon={ImageMinus} title={t('Cut out a photo')} hint="Products, people, animals, anything" info={`Clean edges, also around hair. Uses ${CUTOUT_MINUTES} AI minutes per photo; the original stays in your media.`} action={<PhotoCutoutAction />} />
        <ToolRow icon={Crop} title={t('Auto reframe')} hint={`Follow the face at ${reframeTo}`} info="Changes the project shape and keyframes each clip." action={run('Reframe', reframe)}>
          <Chips value={reframeTo} onChange={setReframeTo} options={[['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['16:9', '16:9']]} />
        </ToolRow>
        <ToolRow icon={ZoomIn} title="Zoom in on activity" hint="For screen recordings" info="Finds clicks, typing and menus in the recording and zooms in on them. Works on a recording, or a mockup with one on its screen. The zooms are keyframes you can change."
          action={run('Zoom', () => {
            const c = needClip(['video', 'compound'], 'a screen recording');
            if (c) autoZoomTask(c.id, { zoom: zoomTo });
          })}>
          <Slider label="Zoom" value={zoomTo} min={1.2} max={3} step={0.1} suffix="×" onChange={setZoomTo} />
        </ToolRow>
        <ToolRow icon={Film} title={t('Scene detection')} hint="Split at every shot change" action={run('Split', scenes)} />
        <ToolRow icon={Waves} title={t('Stabilize')} hint="Smooth shaky footage" action={run('Run', stabilize)} />
        <ToolRow icon={Crosshair} title={t('Track motion')} hint="Pin text or a sticker to an object" action={run('Track', trackMotion)} />
        <ToolRow icon={Wand2} title="Auto enhance" hint="Fix colour and exposure" action={run('Apply', autoColorClip)} />
        <ToolRow icon={ScanFace} title={t('Blur faces')} hint="Inspector › Mask › Blur faces" action={run('Open', blurFaces)} />
      </Group>

      <Group title="Music">
        <ToolRow icon={Music2} title={t('Detect beats')} hint="Add a marker on every beat" action={run('Markers', () => beats(false))}>
          <Btn size="sm" className="w-full" onClick={() => beats(true)}>Cut the main track on the beats</Btn>
        </ToolRow>
      </Group>

      <Group title="Create">
        <ToolRow icon={Zap} title={t('Highlights reel')} hint={`Best ${highlightLen}s into a new project`} action={run('Make', highlights)}>
          <Chips value={highlightLen} onChange={setHighlightLen} options={[[15, '15s'], [30, '30s'], [60, '60s']]} />
        </ToolRow>
      </Group>
    </>
  );
}

/** Which clip the clip tools will use: the selection, else the clip under the playhead. */
function TargetLine() {
  const label = useStudio((s) => {
    const sel = s.doc?.clips.find((c) => c.id === s.selection[s.selection.length - 1]);
    const c = sel || s.doc?.clips.find((x) => ['video', 'image', 'audio'].includes(x.kind) && s.time >= x.start && s.time < clipEnd(x));
    return c ? `${sel ? 'Selected' : 'At playhead'}\u0000${c.name || c.kind}\u0000${c.kind}` : '';
  });
  const [where, name, kind] = label ? label.split('\u0000') : [];
  return (
    <div className="st-ai-target">
      {label ? (
        <>
          <span className="st-ai-target-k">{where}</span>
          <span className="truncate flex-1 min-w-0" title={name}>{name}</span>
          <span className="st-ai-kind">{kind}</span>
        </>
      ) : (
        <span style={{ color: 'var(--s-faint)' }}>Select a clip, or move the playhead over one</span>
      )}
    </div>
  );
}

/** For the selected photo, else the one under the playhead. */
function PhotoCutoutAction() {
  const id = useStudio((s) => {
    const sel = s.doc?.clips.find((c) => c.id === s.selection[s.selection.length - 1]);
    return (sel || s.doc?.clips.find((c) => c.kind === 'image' && s.time >= c.start && s.time < clipEnd(c)))?.id;
  });
  return <PhotoCutoutButton clipId={id} className="st-ai-act" />;
}

function CutoutButton({ onClick }) {
  const on = useStudio((s) => !!s.doc?.clips.find((c) => c.id === s.selection[s.selection.length - 1])?.cutout);
  return (
    <button type="button" className="st-btn sm st-ai-act" aria-pressed={on} onClick={onClick}>{on ? 'On' : 'Off'}</button>
  );
}
