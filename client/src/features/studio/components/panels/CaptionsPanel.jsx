'use client';

/*
 * Captions panel: which videos have captions (generate for the ones that don't), the
 * transcript of the one being edited (word chips, line editing, find & replace, timing),
 * and the caption tools (style, language, import / export, show / hide).
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Captions, Check, ChevronDown, Clock, Crosshair, Download, Eye, EyeOff, Film, Languages, Loader2, Merge, Mic2, MoreHorizontal, Palette, Pencil, Play, Plus, Replace, Scissors, Search, Settings2, SplitSquareVertical, Trash2, Upload, X, Type } from 'lucide-react';
import { SPOKEN_LANGUAGES } from '@framity/shared';
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { LanguageModal } from '@/features/captions/editor/components/LanguageModal';
import { CaptionFilesExport } from '@/features/captions/editor/components/CaptionFilesExport';
import { useLanguageTools } from '@/features/captions/editor/hooks/useLanguageTools';
import { useSpokenWord } from '@/features/captions/editor/hooks/useCaptionPreview';
import { useEditorStore } from '@/features/captions/editor/store';
import { useStudio } from '../../store';
import { runTask, selectedClip } from '../../actions';
import { getBlob } from '../../media';
import { CAPTIONS_ID, activateTranscript, emptyCaptions, hasAnyCaptions, removeTranscript, sourceToTimeline, timelineSegments, transcriptOf } from '../../captions';
import { captionsFromProject, fetchFramityProject, isProcessing, retranscribe, setLink, statusLabel, translate } from '../../framity';
import { parseSubtitles, transcribeBlob } from '../../subtitles';
import { projectDuration, uid } from '../../model';
import { askConvertCaptions } from '../captionConvert';
import { useT } from '../../i18n';
import { Dropdown, InfoTip, Modal, askConfirm, openMenu, pickFiles } from '../ui';

const S = () => useStudio.getState();
const PREF_LANG = 'capflow:studio:caption-lang';
const PREF_WRITING = 'capflow:studio:caption-writing';
const WRITING = [['native', 'Native script'], ['roman', 'Hinglish (Roman)'], ['english', 'English translation']];

const readPref = (k, d) => (typeof window !== 'undefined' && localStorage.getItem(k)) || d;
const writePref = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

/** 75.35 -> "1:15.3" */
const stamp = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

// audio files the server transcribes as they are (server/api/src/lib/video.js AUDIO_EXTENSIONS)
const SERVER_AUDIO = /\.(mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac|weba|aif|aiff|caf|amr|wma|mka)$/i;

/**
 * What to send for transcription. Only the sound matters, so a video's audio track is copied
 * into a small .m4a (no re-encode when the codec fits): a few MB instead of the whole video,
 * which made long or 4K clips wait minutes on the upload alone. Audio files go up as they are.
 * Anything that can't be cut down here is sent whole, as before.
 */
async function asUploadable(media, blob, onProgress) {
  if (media.type === 'audio' && SERVER_AUDIO.test(media.name)) return new File([blob], media.name, { type: blob.type || '' });
  const base = media.name.replace(/\.[^.]+$/, '');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    if (!(await input.getPrimaryAudioTrack().catch(() => null))) {
      if (media.type === 'video' && (await input.getPrimaryVideoTrack().catch(() => null))) throw new Error(`${media.name} has no sound to transcribe`);
    } else {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conv = await Conversion.init({ input, output, video: { discard: true }, audio: {} });
      if (conv.isValid) {
        conv.onProgress = (p) => onProgress?.(p);
        await conv.execute();
        return new File([output.target.buffer], `${base}.m4a`, { type: 'audio/mp4' });
      }
    }
  } catch (e) {
    if (/no sound/.test(e.message)) throw e;
    console.warn('captions: could not take the audio out, sending the whole file', e);
  } finally {
    input.dispose?.();
  }
  if (media.type === 'video') return new File([blob], media.name, { type: blob.type || 'video/mp4' });
  throw new Error(`${media.name}: this audio format cannot be prepared for transcription. Try MP3, M4A or WAV.`);
}

// one bar for the whole job: preparing 0-5 %, upload 5-25 %, the server's own progress 25-100 %
const PREP_END = 0.05;
const UPLOAD_END = 0.25;
/**
 * The server's real progress -> a task's bar, from `start` to 100 %, never moving backwards (a
 * translation queued after the transcription starts its own job at 0). The worker's message
 * ("Recognizing speech · about 2 min left") becomes the label.
 */
function serverProgress(progress, start = UPLOAD_END) {
  let last = start;
  return (status, fraction, message) => {
    last = Math.max(last, start + (1 - start) * Math.max(0, Math.min(1, fraction ?? 0)));
    progress(last, message || statusLabel(status).toLowerCase());
  };
}

const friendly = (e) => (e.status === 401 || /sign in|unauthor/i.test(e.message) ? new Error('Captions use the Framity speech engine: sign in to your account first') : e);

/** Store a server transcription as `mediaId`'s transcript and make it the one being edited (one undo step). */
function setTranscript(project, mediaId) {
  const next = captionsFromProject(project, mediaId);
  S().commit((d) => (d.captions = activateTranscript(d.captions || emptyCaptions(), mediaId, { mediaId, segments: next.segments, language: next.language, engine: next.engine, capflowProjectId: project.id })));
}

/** Transcribe one media item (re-uses the server copy when it already has one). */
function generateFor(mediaId, { lang, writing }) {
  const media = S().doc.media.find((m) => m.id === mediaId);
  if (!media) return;
  const existing = transcriptOf(S().doc.captions, mediaId);
  runTask(`Captions · ${media.name}`, async (progress, signal) => {
    try {
      if (existing?.capflowProjectId) {
        const project = await retranscribe(existing.capflowProjectId, lang === 'auto' ? undefined : lang, undefined, serverProgress(progress), signal);
        setTranscript(project, mediaId);
      } else {
        progress(0, 'preparing audio');
        const file = await asUploadable(media, await getBlob(mediaId), (f) => progress(PREP_END * f, 'preparing audio'));
        let uploaded = false;
        const onServer = serverProgress(progress);
        const { projectId } = await transcribeBlob(file, media.name, { language: lang, writing }, (phase, f, message) => {
          // the upload reports phases (preparing / uploading / finishing), then the server its statuses
          if (!uploaded && !isProcessing(phase)) {
            progress(PREP_END + (UPLOAD_END - PREP_END) * Math.min(1, f || 0), phase === 'uploading' ? 'uploading' : phase);
            return;
          }
          uploaded = true;
          onServer(phase, f, message);
        }, signal);
        setTranscript(await fetchFramityProject(projectId), mediaId);
        // opening that upload from Projects comes back to this Studio project
        setLink(projectId, S().doc.id);
      }
      S().notify(`Captions added for ${media.name}`);
    } catch (e) {
      throw friendly(e);
    }
  }, { mediaId, kind: 'captions' });
}

/** Videos / audio on the timeline (in timeline order), plus any media that has a transcript. */
function useSources() {
  const clips = useStudio((s) => s.doc.clips);
  const media = useStudio((s) => s.doc.media);
  const cap = useStudio((s) => s.doc.captions);
  return useMemo(() => {
    const first = new Map();
    const walk = (list, off = 0) => {
      for (const c of list) {
        if (c.kind === 'compound' && c.nested) walk(c.nested.clips, off + c.start - c.in);
        else if ((c.kind === 'video' || c.kind === 'audio') && c.mediaId && !first.has(c.mediaId)) first.set(c.mediaId, off + c.start);
      }
    };
    walk(clips);
    for (const t of cap?.others || []) if (t.mediaId && !first.has(t.mediaId)) first.set(t.mediaId, Infinity);
    if (cap?.mediaId && !first.has(cap.mediaId)) first.set(cap.mediaId, Infinity);
    return [...first.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([id, at]) => ({ media: media.find((m) => m.id === id), onTimeline: at !== Infinity }))
      .filter((x) => x.media && (x.media.type !== 'video' || x.media.hasAudio !== false || transcriptOf(cap, x.media.id)));
  }, [clips, media, cap]);
}

export function CaptionsPanel() {
  const t = useT();
  const cap = useStudio((s) => s.doc.captions);
  const docName = useStudio((s) => s.doc.name);
  const selection = useStudio((s) => s.selection);
  const tasks = useStudio((s) => s.tasks);
  const [lang, setLang] = useState(() => readPref(PREF_LANG, 'auto'));
  const [writing, setWriting] = useState(() => readPref(PREF_WRITING, 'native'));
  const [showSettings, setShowSettings] = useState(false);
  const [modal, setModal] = useState(null);
  const tools = useLanguageTools();
  const sources = useSources();
  const any = hasAnyCaptions(cap);
  const hidden = cap?.enabled === false;

  const taskFor = (mediaId) => tasks.find((x) => x.kind === 'captions' && x.mediaId === mediaId);
  const anyBusy = tasks.some((x) => x.kind === 'captions');
  const generate = async (mediaId) => {
    if (transcriptOf(cap, mediaId) && !(await askConfirm({ title: 'Re-generate captions?', message: 'The current captions of this video, including your edits, are replaced by a new transcription.', confirmLabel: 'Re-generate' }))) return;
    generateFor(mediaId, { lang, writing });
  };

  // the selected clip's video has no captions yet: offer them right away
  const sel = selection.length === 1 ? selectedClip() : null;
  const selMedia = sel && (sel.kind === 'video' || sel.kind === 'audio') ? S().doc.media.find((m) => m.id === sel.mediaId) : null;
  const selNeeds = selMedia && !transcriptOf(cap, selMedia.id) && !taskFor(selMedia.id);

  const needServer = () => {
    if (cap.capflowProjectId && cap.mediaId) return true;
    S().notify('Generate captions with the speech engine first (imported subtitle files can’t be re-transcribed)', 'error');
    return false;
  };
  const onRetranscribe = (language, engine) => {
    if (!needServer()) return;
    const mediaId = cap.mediaId;
    runTask('Re-transcribing', async (progress, signal) => {
      try {
        setTranscript(await retranscribe(cap.capflowProjectId, language, engine, serverProgress(progress, 0), signal), mediaId);
        S().notify('Captions re-transcribed');
      } catch (e) {
        throw friendly(e);
      }
    }, { mediaId, kind: 'captions' });
  };
  const onTranslate = (target) => {
    if (!needServer()) return;
    const mediaId = cap.mediaId;
    runTask('Translating captions', async (progress, signal) => {
      try {
        setTranscript(await translate(cap.capflowProjectId, target, serverProgress(progress, 0), signal), mediaId);
        S().notify('Captions translated');
      } catch (e) {
        throw friendly(e);
      }
    }, { mediaId, kind: 'captions' });
  };

  const importFile = async () => {
    const [file] = await pickFiles({ accept: '.srt,.vtt', multiple: false });
    if (!file) return;
    const parsed = parseSubtitles(await file.text());
    if (!parsed.length) return S().notify('No captions found in that file', 'error');
    const segments = parsed.map((s, i) => {
      const parts = s.text.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
      const d = (s.end - s.start) / Math.max(1, parts.length);
      return { id: `srt${i}`, start: s.start, end: s.end, text: parts.join(' '), words: parts.map((word, j) => ({ word, start: s.start + j * d, end: s.start + (j + 1) * d })) };
    });
    // a subtitle file is timed to the timeline, not to one video
    S().commit((d) => (d.captions = activateTranscript(d.captions || emptyCaptions(), null, { mediaId: null, segments, language: d.captions?.language || 'auto', engine: 'file', capflowProjectId: null })));
    S().notify(`Imported ${segments.length} captions`);
  };

  const sourceMenu = (e, m, tr) => openMenu(e, [
    { label: tr ? 'Re-generate captions' : 'Generate captions', icon: Mic2, disabled: !!taskFor(m.id), onClick: () => generate(m.id) },
    tr && cap.mediaId !== m.id && { label: 'Edit these captions', icon: Pencil, onClick: () => S().commit((d) => (d.captions = activateTranscript(d.captions, m.id))) },
    tr && '-',
    tr && { label: 'Remove captions', icon: Trash2, onClick: async () => (await askConfirm({ title: 'Remove captions?', message: `The captions of "${m.name}" are deleted.`, confirmLabel: 'Remove', danger: true })) && S().commit((d) => (d.captions = removeTranscript(d.captions, m.id))) },
  ]);

  return (
    <div className="st-cap-panel flex flex-col h-full min-h-0">
      {/* tools */}
      <div className="st-cap-tools">
        <button type="button" className="st-cap-tool" disabled={!any} onClick={() => (S().select([CAPTIONS_ID]), S().setPref('showRight', true))} title="Caption templates, font, colours, animation and line grouping">
          <Palette className="w-3.5 h-3.5" />Style
        </button>
        <button type="button" className="st-cap-tool" disabled={!any} onClick={askConvertCaptions} title="Turn the captions into editable text layers (like Premiere's Upgrade caption to graphic)">
          <Type className="w-3.5 h-3.5" />To text
        </button>
        <button type="button" className="st-cap-tool" disabled={!cap?.segments?.length} onClick={() => setModal('language')} title="Hinglish, Hindi style, translate, or re-transcribe in another language">
          <Languages className="w-3.5 h-3.5" />Language
        </button>
        <div className="flex-1" />
        <div className="st-media-types" role="group" aria-label="Caption files">
          <button type="button" title={t('Import SRT / VTT')} aria-label="Import subtitle file" onClick={importFile}><Upload className="w-3.5 h-3.5" /></button>
          <button type="button" title="Export caption files (SRT, VTT, ASS…)" aria-label="Export caption files" disabled={!any} onClick={() => setModal('files')}><Download className="w-3.5 h-3.5" /></button>
          <button type="button" aria-pressed={!hidden && any} title={hidden ? 'Captions hidden: click to show' : 'Hide captions in the video'} aria-label={hidden ? 'Show captions' : 'Hide captions'} disabled={!any} onClick={() => S().commit((d) => (d.captions = { ...d.captions, enabled: d.captions.enabled === false }))}>
            {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {hidden && any && (
        <button type="button" className="st-cap-note" onClick={() => S().commit((d) => (d.captions = { ...d.captions, enabled: true }))}>
          <EyeOff className="w-3.5 h-3.5" />Captions are hidden in the video. <b>Show</b>
        </button>
      )}

      {selNeeds && (
        <div className="st-cap-prompt">
          <span className="st-cap-prompt-icon"><Captions className="w-4 h-4" /></span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{selMedia.name}</div>
            <div className="st-cap-sub">The selected clip has no captions yet</div>
          </div>
          <button type="button" className="st-cap-primary" onClick={() => generate(selMedia.id)}><Mic2 className="w-3.5 h-3.5" />Generate</button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col">
        {/* sources */}
        <div className="st-cap-section">
          <div className="st-cap-head">
            <span>Videos</span>
            <span className="st-cap-count">{sources.length}</span>
            <div className="flex-1" />
            <button type="button" className="st-cap-settings" aria-pressed={showSettings} onClick={() => setShowSettings((v) => !v)} title="Transcription language and script">
              <Settings2 className="w-3 h-3" />
              <span>{lang === 'auto' ? 'Auto-detect' : SPOKEN_LANGUAGES.find((l) => l.code === lang)?.name || lang}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${showSettings ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {showSettings && (
            <div className="st-cap-settings-box">
              <label>
                <span className="inline-flex items-center gap-1">Spoken language<InfoTip>Used when you generate captions. Speech-to-text with word timing (Framity engine).</InfoTip></span>
                <Dropdown value={lang} onChange={(v) => (setLang(v), writePref(PREF_LANG, v))} options={SPOKEN_LANGUAGES.map((l) => [l.code, `${l.flag} ${l.name}`])} ariaLabel="Spoken language" />
              </label>
              <label>
                <span>Write captions in</span>
                <Dropdown value={writing} onChange={(v) => (setWriting(v), writePref(PREF_WRITING, v))} options={WRITING} ariaLabel="Write captions in" />
              </label>
            </div>
          )}

          {sources.length === 0 ? (
            <div className="st-cap-empty">
              <span className="st-cap-empty-icon"><Captions className="w-5 h-5" /></span>
              <span className="font-semibold" style={{ color: 'var(--s-text)' }}>No video on the timeline</span>
              <span>Add a video or audio clip, then generate its captions here. You can also import an SRT / VTT file.</span>
              <button type="button" className="st-cap-tool mt-1" onClick={importFile}><Upload className="w-3.5 h-3.5" />Import subtitle file</button>
            </div>
          ) : (
            <div className="st-cap-sources">
              {sources.map(({ media: m, onTimeline }) => {
                const tr = transcriptOf(cap, m.id);
                const task = taskFor(m.id);
                const active = cap?.mediaId === m.id && !!tr;
                const words = tr ? tr.segments.reduce((n, s) => n + (s.words?.length || 0), 0) : 0;
                return (
                  <div key={m.id} className="st-cap-source" data-active={active || undefined} onClick={() => tr && !active && S().commit((d) => (d.captions = activateTranscript(d.captions, m.id)))} title={tr && !active ? 'Click to edit these captions' : undefined}>
                    <div className="st-cap-thumb">
                      {m.thumb ? <img src={m.thumb} alt="" /> : m.type === 'audio' ? <AudioLines className="w-3.5 h-3.5" /> : <Film className="w-3.5 h-3.5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="st-cap-name truncate">{m.name}</span>
                        {active && <span className="st-cap-tag">Editing</span>}
                      </div>
                      {task ? (
                        <div className="st-cap-progress">
                          <span className="st-cap-bar"><span style={{ width: `${Math.round((task.progress || 0) * 100)}%` }} /></span>
                          <span>{Math.round((task.progress || 0) * 100)}%</span>
                        </div>
                      ) : (
                        <div className="st-cap-sub truncate">
                          {tr ? (
                            <><Check className="w-3 h-3 inline -mt-px mr-0.5" style={{ color: 'var(--s-ok)' }} />{tr.segments.length} lines · {words} words{tr.language && tr.language !== 'auto' ? ` · ${tr.language}` : ''}</>
                          ) : onTimeline ? 'No captions yet' : 'Not on the timeline'}
                        </div>
                      )}
                    </div>
                    {task ? (
                      <button type="button" className="st-cap-icon" title="Cancel" onClick={(e) => (e.stopPropagation(), task.cancel?.())}><X className="w-3.5 h-3.5" /></button>
                    ) : !tr ? (
                      <button type="button" className="st-cap-primary" onClick={(e) => (e.stopPropagation(), generate(m.id))}><Mic2 className="w-3.5 h-3.5" />Generate</button>
                    ) : null}
                    <button type="button" className="st-cap-icon" title="More" onClick={(e) => (e.stopPropagation(), sourceMenu(e, m, tr))}><MoreHorizontal className="w-3.5 h-3.5" /></button>
                  </div>
                );
              })}
              {(() => {
                // an imported SRT / VTT: timed to the timeline, not to a video
                const file = transcriptOf(cap, null);
                if (!file) return null;
                const active = !cap.mediaId;
                return (
                  <div className="st-cap-source" data-active={active || undefined} onClick={() => !active && S().commit((d) => (d.captions = activateTranscript(d.captions, null)))} title={active ? undefined : 'Click to edit these captions'}>
                    <div className="st-cap-thumb"><Captions className="w-3.5 h-3.5" /></div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5"><span className="st-cap-name">Subtitle file</span>{active && <span className="st-cap-tag">Editing</span>}</div>
                      <div className="st-cap-sub">{file.segments.length} lines · timed to the timeline</div>
                    </div>
                    <button type="button" className="st-cap-icon" title="Remove" onClick={async (e) => {
                      e.stopPropagation();
                      if (await askConfirm({ title: 'Remove imported subtitles?', confirmLabel: 'Remove', danger: true })) S().commit((d) => (d.captions = removeTranscript(d.captions, null)));
                    }}><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* transcript of the one being edited */}
        {cap?.segments?.length > 0 ? (
          <Transcript tools={tools} busy={anyBusy} />
        ) : any ? (
          <p className="st-label text-center px-4 py-6">Pick a video above to edit its captions.</p>
        ) : null}
      </div>

      {modal === 'language' && (
        <LanguageModal
          onClose={() => setModal(null)}
          onConvertToHinglish={tools.convertToHinglish}
          onApplyHindiStyle={tools.applyHindiStyle}
          onRetranscribe={onRetranscribe}
          onTranslate={onTranslate}
          isRetranscribing={anyBusy}
          engine={cap?.engine}
        />
      )}
      {modal === 'files' && (
        <Modal title="Export caption files" onClose={() => setModal(null)} width={620}>
          <CaptionFilesExport segments={timelineSegments(S().doc)} style={cap.style} title={docName} language={cap.language} duration={projectDuration(S().doc)} />
        </Modal>
      )}
    </div>
  );
}

// ---- transcript editor ---------------------------------------------------------------------

/** New text for a line: same word count keeps each word's timing, otherwise spread evenly. */
function retimeLine(seg, text) {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  const words = parts.length === seg.words.length
    ? seg.words.map((w, i) => ({ ...w, word: parts[i] }))
    : parts.map((word, i) => {
        const d = (seg.end - seg.start) / parts.length;
        return { word, start: seg.start + i * d, end: seg.start + (i + 1) * d };
      });
  return { ...seg, text: parts.join(' '), words };
}

const shiftSegments = (segments, by) => segments.map((s) => {
  const words = s.words.map((w) => ({ ...w, start: Math.max(0, w.start + by), end: Math.max(0.01, w.end + by) }));
  return { ...s, start: Math.max(0, s.start + by), end: Math.max(0.01, s.end + by), words };
});

function countMatches(segments, q) {
  if (!q) return 0;
  const needle = q.toLowerCase();
  let n = 0;
  for (const s of segments) for (const w of s.words) if (w.word.toLowerCase().includes(needle)) n++;
  return n;
}

function Transcript({ tools, busy }) {
  const segments = useEditorStore((s) => s.segments);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const replaceSegments = useEditorStore((s) => s.replaceSegments);
  const searchAndReplace = useEditorStore((s) => s.searchAndReplace);
  const spoken = useSpokenWord();
  const [follow, setFollow] = useState(true);
  const [find, setFind] = useState(false);
  const [q, setQ] = useState('');
  const [rep, setRep] = useState('');
  const [editId, setEditId] = useState(null);
  const listRef = useRef(null);
  const matches = useMemo(() => countMatches(segments, q), [segments, q]);
  const words = useMemo(() => segments.reduce((n, s) => n + s.words.length, 0), [segments]);

  // keep the spoken line in view while playing
  useEffect(() => {
    if (!follow || !isPlaying || spoken.segmentId == null) return;
    listRef.current?.querySelector(`[data-segment-id="${CSS.escape(String(spoken.segmentId))}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [follow, isPlaying, spoken.segmentId]);

  const seek = (src) => {
    const tl = sourceToTimeline(S().doc, src);
    if (tl === null) return S().notify('That part of the video was cut from the timeline');
    S().setTime(tl);
  };

  // a new line at the playhead (source time of the video being captioned)
  const addLine = () => {
    const ed = useEditorStore.getState();
    const t = ed.currentTime;
    if (!(t >= 0)) return S().notify('Move the playhead over the captioned video first', 'error');
    const seg = { id: uid('cap_'), start: t, end: t + 1.5, text: 'New caption', words: [{ word: 'New', start: t, end: t + 0.75 }, { word: 'caption', start: t + 0.75, end: t + 1.5 }] };
    replaceSegments([...ed.segments, seg].sort((a, b) => a.start - b.start));
    setEditId(seg.id);
  };

  const moreMenu = (e) => openMenu(e, [
    { label: 'Add a line at the playhead', icon: Plus, onClick: addLine },
    '-',
    { render: () => <div className="st-cap-menu-title"><Clock className="w-3 h-3" />Shift all captions (fix sync)</div> },
    ...[[-0.5, 'Earlier by 0.5 s'], [-0.1, 'Earlier by 0.1 s'], [0.1, 'Later by 0.1 s'], [0.5, 'Later by 0.5 s']].map(([by, label]) => ({
      label, onClick: () => replaceSegments(shiftSegments(useEditorStore.getState().segments, by)),
    })),
    '-',
    { label: 'Convert Hindi to Hinglish (Roman letters)', icon: Languages, onClick: tools.convertToHinglish },
  ]);

  return (
    <div className="st-cap-section flex-1 min-h-0 flex flex-col !pb-0">
      <div className="st-cap-head">
        <span>Transcript</span>
        <span className="st-cap-count">{segments.length} lines · {words} words</span>
        <div className="flex-1" />
        <div className="st-media-types" role="group" aria-label="Transcript tools">
          <button type="button" aria-pressed={follow} title={follow ? 'Follow playback: on' : 'Follow playback: off'} aria-label="Follow playback" onClick={() => setFollow((f) => !f)}><Crosshair className="w-3.5 h-3.5" /></button>
          <button type="button" aria-pressed={find} title="Find & replace" aria-label="Find and replace" onClick={() => setFind((f) => !f)}><Search className="w-3.5 h-3.5" /></button>
          <button type="button" title="Add a line at the playhead" aria-label="Add line" onClick={addLine}><Plus className="w-3.5 h-3.5" /></button>
          <button type="button" title="More: timing, Hinglish" aria-label="More" onClick={moreMenu}><MoreHorizontal className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      {tools.showHinglishSuccess && <div className="st-cap-ok"><Check className="w-3.5 h-3.5" />Converted to Hinglish</div>}

      {find && (
        <div className="st-cap-find">
          <label className="st-media-search">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <input autoFocus placeholder="Find…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find" />
            {q && <span className="st-cap-matches" data-none={!matches || undefined}>{matches}</span>}
          </label>
          <div className="flex gap-1.5">
            <label className="st-media-search">
              <Replace className="w-3.5 h-3.5 shrink-0" />
              <input placeholder="Replace with…" value={rep} onChange={(e) => setRep(e.target.value)} aria-label="Replace with" />
            </label>
            <button type="button" className="st-cap-tool" disabled={!q || !matches} onClick={() => searchAndReplace(q, rep)} title="Replace every match">Replace all</button>
          </div>
        </div>
      )}

      {busy && <div className="st-cap-busy"><Loader2 className="w-3.5 h-3.5 animate-spin" />Working on captions…</div>}

      <div ref={listRef} className="flex-1 min-h-0 st-scroll st-cap-list">
        {segments.map((seg, i) => (
          <Line
            key={seg.id}
            seg={seg}
            isLast={i === segments.length - 1}
            spokenIndex={spoken.segmentId === seg.id ? spoken.wordIndex : null}
            query={q && find ? q.toLowerCase() : ''}
            editing={editId === seg.id}
            onEdit={(on) => setEditId(on ? seg.id : null)}
            onSeek={seek}
          />
        ))}
      </div>
    </div>
  );
}

const Line = memo(function Line({ seg, isLast, spokenIndex, query, editing, onEdit, onSeek }) {
  const replaceSegments = useEditorStore((s) => s.replaceSegments);
  const merge = useEditorStore((s) => s.mergeWithNextSegment);
  const remove = useEditorStore((s) => s.deleteSegment);
  const [wordEdit, setWordEdit] = useState(null);
  const [text, setText] = useState(seg.text || seg.words.map((w) => w.word).join(' '));
  const current = spokenIndex !== null;

  useEffect(() => {
    if (editing) setText(seg.words.map((w) => w.word).join(' '));
  }, [editing, seg]);

  const saveLine = () => {
    const next = retimeLine(seg, text);
    const all = useEditorStore.getState().segments;
    replaceSegments(next ? all.map((s) => (s.id === seg.id ? next : s)) : all.filter((s) => s.id !== seg.id));
    onEdit(false);
  };

  return (
    <div data-segment-id={seg.id} className="st-cap-line group" data-current={current || undefined} style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 84px' }}>
      <div className="st-cap-line-head">
        <button type="button" className="st-cap-time" onClick={() => onSeek(seg.start)} title="Jump here">
          <Play className="w-2.5 h-2.5 fill-current" />{stamp(seg.start)}<span className="opacity-50">→</span>{stamp(seg.end)}
        </button>
        <span className="st-cap-dur">{(seg.end - seg.start).toFixed(1)}s</span>
        <div className="flex-1" />
        <div className="st-cap-line-actions">
          <button type="button" title="Edit line text" aria-label="Edit line" onClick={() => onEdit(!editing)}><Pencil className="w-3 h-3" /></button>
          <button type="button" title="Merge with the next line" aria-label="Merge with next line" disabled={isLast} onClick={() => merge(seg.id)}><Merge className="w-3 h-3" /></button>
          <button type="button" className="danger" title="Delete line" aria-label="Delete line" onClick={() => remove(seg.id)}><Trash2 className="w-3 h-3" /></button>
        </div>
      </div>

      {editing ? (
        <div className="st-cap-edit">
          <textarea
            autoFocus
            value={text}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                saveLine();
              }
              if (e.key === 'Escape') onEdit(false);
              e.stopPropagation();
            }}
          />
          <div className="flex items-center gap-1.5">
            <span className="flex-1"><InfoTip>Enter to save · Esc to cancel</InfoTip></span>
            <button type="button" className="st-cap-tool" onClick={() => onEdit(false)}>Cancel</button>
            <button type="button" className="st-cap-primary" onClick={saveLine}>Save</button>
          </div>
        </div>
      ) : (
        <div className="st-cap-words">
          {seg.words.map((w, i) => (wordEdit === i ? (
            <WordEditor key={i} segId={seg.id} index={i} word={w} onDone={() => setWordEdit(null)} />
          ) : (
            <Word key={i} segId={seg.id} index={i} word={w} spoken={spokenIndex === i} match={!!query && w.word.toLowerCase().includes(query)} isLast={i === seg.words.length - 1} onSeek={onSeek} onEdit={() => setWordEdit(i)} />
          )))}
        </div>
      )}
    </div>
  );
});

/** Click to jump, double-click to edit; hover shows the word tools. */
function Word({ segId, index, word, spoken, match, isLast, onSeek, onEdit }) {
  const split = useEditorStore((s) => s.splitWord);
  const mergeNext = useEditorStore((s) => s.mergeWords);
  const del = useEditorStore((s) => s.deleteWord);
  const newLine = useEditorStore((s) => s.splitSegmentAt);
  return (
    <span className="st-cap-word-wrap">
      <button type="button" className="st-cap-word" data-spoken={spoken || undefined} data-match={match || undefined} onClick={() => onSeek(word.start)} onDoubleClick={onEdit} title={`${stamp(word.start)} · double-click to edit`}>
        {word.word}
      </button>
      <span className="st-cap-word-tools">
        <button type="button" title="Edit word" onClick={onEdit}><Pencil className="w-2.5 h-2.5" /></button>
        {index > 0 && <button type="button" title="Start a new line from this word" onClick={() => newLine(segId, index)}><SplitSquareVertical className="w-2.5 h-2.5" /></button>}
        <button type="button" title="Split word in two" onClick={() => split(segId, index)}><Scissors className="w-2.5 h-2.5" /></button>
        <button type="button" title="Merge with next word" disabled={isLast} onClick={() => mergeNext(segId, index)}><Merge className="w-2.5 h-2.5" /></button>
        <button type="button" className="danger" title="Delete word" onClick={() => del(segId, index)}><Trash2 className="w-2.5 h-2.5" /></button>
      </span>
    </span>
  );
}

function WordEditor({ segId, index, word, onDone }) {
  const update = useEditorStore((s) => s.updateWordText);
  const [text, setText] = useState(word.word);
  const save = () => {
    update(segId, index, text);
    onDone();
  };
  return (
    <input
      autoFocus
      className="st-cap-word-input"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') onDone();
        e.stopPropagation();
      }}
      style={{ width: `${Math.max(4, text.length + 2)}ch` }}
    />
  );
}
