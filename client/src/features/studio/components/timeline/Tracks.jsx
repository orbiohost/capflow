'use client';

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, ChevronRight, Plus, AudioLines, Captions, Eye, Film, Layers, EyeOff, Lock, LockOpen, MoreHorizontal, Volume2, VolumeX,
} from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import * as ops from '../../ops';
import { useT } from '../../i18n';
import { CAPTIONS_ID, findIndexAt, hasAnyCaptions, timelineSegments } from '../../captions';
import { Btn, askText, openMenu } from '../ui';
import { askConvertCaptions } from '../captionConvert';
import { HEADER_W, TRACK_SIZES, COLLAPSED_H, MIN_TRACK_H, MAX_TRACK_H, PHONE_TL, clipDetail, trackHeight } from './shared';
import { ClipView, CutButtons, TransitionBlocks, TrimHandles } from './ClipView';
import { KIND_ICONS } from '../../mobile/kindIcons';

/** Phones: the button at the left edge of a layer: what it holds, and its menu (mute, hide, lock…). */
function LaneButton({ icon: Icon, label, off, onClick }) {
  return <button type="button" className="m-lane" aria-label={label} data-off={off || undefined} onPointerDown={(e) => e.stopPropagation()} onClick={onClick}><Icon className="w-4 h-4" /></button>;
}

/** Phones: an empty layer says what goes there. */
const EMPTY_HINTS = {
  media: ['Tap to add video or photo', 'media'], audio: ['Tap to add music', 'audio'],
  text: ['Tap to add text', 'text'], stickers: ['Tap to add sticker', 'stickers'],
};
function EmptyLane({ id }) {
  const t = useT();
  const [label, tool] = EMPTY_HINTS[id];
  return (
    <button type="button" className="m-lane-add" onPointerDown={(e) => e.stopPropagation()} onClick={() => window.dispatchEvent(new CustomEvent('studio:phone-tool', { detail: tool }))}>
      <Plus className="w-3.5 h-3.5" />{t(label)}
    </button>
  );
}

/** Captions above the tracks: transcript lines or single words, click to jump there and edit the style. */
export function CaptionLane() {
  const doc = useStudio((s) => s.doc);
  const zoom = useStudio((s) => s.zoom);
  const selected = useStudio((s) => s.selection.includes(CAPTIONS_ID));
  const [mode, setMode] = useState(() => (typeof window !== 'undefined' && localStorage.getItem('capflow:studio:caption-lane')) || 'sentences');
  const S = useStudio.getState;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only the parts of the project that captions come from
  const lines = useMemo(() => timelineSegments(doc), [doc.captions, doc.clips, doc.tracks]);
  const nested = useStudio((s) => s.compPath.length > 0);
  const items = useMemo(() => (mode === 'words' ? lines.flatMap((l) => l.words.map((w) => ({ start: w.start, end: w.end, text: w.word }))) : lines), [lines, mode]);
  // re-render when the active block changes, not on every frame
  const activeIndex = useStudio(useCallback((s) => findIndexAt(items, s.time), [items]));
  // captions are the project's: inside a composition the viewer doesn't show them either
  if (nested || !hasAnyCaptions(doc.captions)) return null;
  const hidden = doc.captions.enabled === false;
  const captionMenu = (e) => openMenu(e, [
    { label: 'Convert to text layers…', onClick: askConvertCaptions },
    { label: hidden ? 'Show captions' : 'Hide captions', onClick: () => S().commit((d) => (d.captions = { ...d.captions, enabled: d.captions.enabled === false })) },
  ]);
  const setLaneMode = (m) => {
    setMode(m);
    try {
      localStorage.setItem('capflow:studio:caption-lane', m);
    } catch {}
  };
  return (
    <div className="flex" style={{ height: 30, borderBottom: '1px solid var(--s-line)' }}>
      <div className="st-track-head sticky left-0 z-20 shrink-0 flex items-center gap-1.5 px-1.5" style={{ width: HEADER_W, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }} onContextMenu={captionMenu}>
        {PHONE_TL && <LaneButton icon={hidden ? EyeOff : Captions} label="Captions: options" off={hidden} onClick={captionMenu} />}
        <span className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--s-raised)', color: 'var(--s-dim)' }}>
          <Captions className="w-3 h-3" />
        </span>
        <span className="flex-1 text-[11px] font-medium truncate" style={{ color: hidden ? 'var(--s-faint)' : undefined }}>Captions</span>
        <Btn
          icon
          size="sm"
          variant="ghost"
          className="st-cap-eye"
          pressed={!hidden}
          title={hidden ? 'Captions are hidden in the video: click to show' : 'Hide captions in the video'}
          aria-label={hidden ? 'Show captions' : 'Hide captions'}
          onClick={() => S().commit((d) => (d.captions = { ...d.captions, enabled: d.captions.enabled === false }))}
        >
          {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </Btn>
        <div className="st-seg" role="group" aria-label="Caption lane">
          <button type="button" aria-pressed={mode === 'sentences'} onClick={() => setLaneMode('sentences')} title="One block per line">Lines</button>
          <button type="button" aria-pressed={mode === 'words'} onClick={() => setLaneMode('words')} title="One block per word">Words</button>
        </div>
      </div>
      <div className={`st-cap-lane relative flex-1 ${selected ? 'selected' : ''}`} style={{ opacity: hidden ? 0.45 : 1 }} onContextMenu={captionMenu}>
        {items.map((it, i) => {
          const GAP = 2;
          const w = Math.max(3, (it.end - it.start) * zoom - GAP);
          const textW = it.text.length * 6 + 11;
          const active = i === activeIndex;
          // too short to label: a slim bar (the word is in the tooltip); the spoken one always shows its text
          const tiny = !active && w < 20;
          const fade = !active && !tiny && textW > w;
          // the spoken word grows to fit its text, centred on its own time span
          const width = active ? Math.max(w, Math.min(textW, 260)) : w;
          const left = it.start * zoom + GAP / 2 - (width - w) / 2;
          return (
            <button
              key={i}
              type="button"
              title={it.text}
              className={`st-cap-block ${active ? 'active' : ''} ${tiny ? 'tiny' : ''} ${fade ? 'fade' : ''}`}
              style={{ left: Math.max(0, left), width }}
              onPointerDown={(e) => {
                e.stopPropagation();
                S().select([CAPTIONS_ID]);
                S().setPlaying(false);
                S().setTime(it.start + 0.001);
              }}
            >
              {tiny ? '' : it.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const NO_CLIPS = [];

/** The clips of each track (trackId -> clips); a track's list keeps its reference while its clips do. */
export function useTrackClips(clips) {
  const cache = useRef(new Map());
  return useMemo(() => {
    const next = new Map();
    for (const c of clips) {
      let list = next.get(c.trackId);
      if (!list) next.set(c.trackId, (list = []));
      list.push(c);
    }
    for (const [id, list] of next) {
      const old = cache.current.get(id);
      if (old && old.length === list.length && old.every((c, i) => c === list[i])) next.set(id, old);
    }
    cache.current = next;
    return next;
  }, [clips]);
}

export const TrackRow = memo(function TrackRow({ track, size, clips, mediaById, zoom, selection, onClipPointerDown, onLanePointerDown, highlighted, hint }) {
  const h = trackHeight(track, size);
  return (
    <div className="flex" data-track-id={track.id} style={{ height: h, borderBottom: '1px solid var(--s-line)' }}>
      <TrackHeader track={track} height={h} size={size} kind={PHONE_TL ? clips[0]?.kind : undefined} />
      <div className="relative flex-1" style={{ background: highlighted ? 'var(--s-accent-soft)' : track.main ? 'rgba(255,255,255,0.025)' : undefined, opacity: track.hidden ? 0.45 : 1 }} onPointerDown={onLanePointerDown}>
        {clips.map((clip) => (
          <ClipView key={clip.id} clip={clip} media={mediaById.get(clip.mediaId)} zoom={zoom} selected={selection.includes(clip.id)} locked={track.locked} onPointerDown={onClipPointerDown} height={h} collapsed={!!track.collapsed} />
        ))}
        {hint && <EmptyLane id={hint} />}
        {PHONE_TL && !track.locked && clips.map((clip) => selection.includes(clip.id) && <TrimHandles key={clip.id} clip={clip} zoom={zoom} onPointerDown={onClipPointerDown} />)}
        {track.type !== 'audio' && <TransitionBlocks clips={clips} zoom={zoom} selection={selection} locked={track.locked} small={clipDetail(h, track.collapsed) === 'small'} />}
        {PHONE_TL && track.type !== 'audio' && !track.locked && <CutButtons clips={clips} zoom={zoom} selection={selection} />}
      </div>
    </div>
  );
});

function TrackHeader({ track, height, size, kind }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const S = useStudio.getState;
  const update = (changes) => S().commit((d) => Object.assign(d.tracks.find((x) => x.id === track.id), changes));
  // view-only changes (height, collapsed) aren't undo steps, but are saved with the project
  const setView = (changes) => S().mutate((d) => Object.assign(d.tracks.find((x) => x.id === track.id), changes));
  const toggleCollapsed = () => setView({ collapsed: !track.collapsed });
  // drag the bottom edge to make this one track taller or shorter (double-click: back to default)
  const startResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const h0 = track.collapsed ? COLLAPSED_H : height;
    const k = TRACK_SIZES[size] || 1;
    S().checkpoint();
    const move = (ev) => {
      const h = Math.max(MIN_TRACK_H, Math.min(MAX_TRACK_H, h0 + ev.clientY - y0));
      setView({ collapsed: false, height: Math.round(h / k) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const audioish = track.type === 'audio' || track.type === 'video';
  // source patching (Premiere): V1 / A1 ... the track Source monitor edits go to. One target per type.
  const code = useStudio((s) => {
    const same = s.doc.tracks.filter((x) => x.type === track.type);
    const i = same.findIndex((x) => x.id === track.id);
    // V1 is the bottom video track (the main one), A1 the top audio track, as in Premiere
    return track.type === 'audio' ? `A${i + 1}` : `V${same.length - i}`;
  });
  const targeted = useStudio((s) => {
    const same = s.doc.tracks.filter((x) => x.type === track.type);
    const tgt = same.find((x) => x.target) || (track.type === 'video' ? same.find((x) => x.main) || same[same.length - 1] : same[0]);
    return tgt?.id === track.id;
  });
  const setTarget = () => S().commit((d) => d.tracks.forEach((x) => x.type === track.type && (x.target = x.id === track.id)));
  const menu = (e) =>
    openMenu(e, [
      { label: t('Rename'), onClick: async () => {
        if (!PHONE_TL) return setEditing(true);
        const name = await askText({ title: t('Rename'), value: track.name });
        if (name) update({ name });
      } },
      { label: track.locked ? 'Unlock' : t('Lock'), onClick: () => update({ locked: !track.locked }) },
      track.type !== 'audio' && { label: track.hidden ? 'Show' : t('Hide'), onClick: () => update({ hidden: !track.hidden }) },
      audioish && { label: track.muted ? 'Unmute' : t('Mute'), onClick: () => update({ muted: !track.muted }) },
      { label: track.solo ? 'Unsolo' : t('Solo'), onClick: () => update({ solo: !track.solo }) },
      '-',
      { label: 'Add track above', onClick: () => S().commit((d) => ops.addTrack(d, track.type, d.tracks.findIndex((x) => x.id === track.id))) },
      { label: 'Add track below', onClick: () => S().commit((d) => ops.addTrack(d, track.type, d.tracks.findIndex((x) => x.id === track.id) + 1)) },
      '-',
      { label: t('Move up'), onClick: () => S().commit((d) => ops.moveTrack(d, track.id, -1)) },
      { label: t('Move down'), onClick: () => S().commit((d) => ops.moveTrack(d, track.id, 1)) },
      { label: 'Select all clips on track', onClick: () => S().select(S().doc.clips.filter((c) => c.trackId === track.id).map((c) => c.id)) },
      '-',
      { label: track.collapsed ? 'Expand track' : 'Collapse track', onClick: toggleCollapsed },
      track.height && { label: 'Reset track height', onClick: () => setView({ height: null }) },
      '-',
      { label: t('Remove track'), disabled: track.main, onClick: () => S().commit((d) => ops.removeTrack(d, track.id)) },
    ]);
  return (
    <div
      className="st-track-head sticky left-0 z-20 shrink-0 flex items-center gap-0 px-1.5"
      style={{ width: HEADER_W, height, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }}
      onContextMenu={menu}
    >
      {PHONE_TL && (
        <LaneButton label={`${track.name}: options`} off={track.locked || track.hidden || track.muted} onClick={menu}
          icon={track.locked ? Lock : track.hidden ? EyeOff : track.muted ? VolumeX : track.type === 'audio' ? AudioLines : track.main ? Film : KIND_ICONS[kind] || Layers} />
      )}
      {(track.type === 'video' || track.type === 'audio') && (
        <button type="button" className="st-track-target" aria-pressed={targeted} title={`${code}: ${targeted ? 'Source monitor edits land on this track' : 'Click to send Source monitor edits to this track'}`} onClick={setTarget}>{code}</button>
      )}
      <button type="button" className="st-track-fold" title={track.collapsed ? 'Expand track' : 'Collapse track'} aria-label={track.collapsed ? 'Expand track' : 'Collapse track'} aria-expanded={!track.collapsed} onClick={toggleCollapsed}>
        {track.collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>
      <div className="flex-1 min-w-0" onDoubleClick={() => setEditing(true)}>
        {editing ? (
          <input
            autoFocus
            className="st-input"
            style={{ height: 22 }}
            defaultValue={track.name}
            onBlur={(e) => {
              update({ name: e.target.value || track.name });
              setEditing(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        ) : (
          <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium" title={`${track.name} — double-click to rename`}>
            <TrackIcon type={track.type} main={track.main} onMenu={menu} />
            <span className="truncate">{track.name}</span>
          </div>
        )}
      </div>
      <Btn icon size="sm" variant="ghost" title={track.locked ? 'Unlock track' : 'Lock track'} onClick={() => update({ locked: !track.locked })}>
        {track.locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5 opacity-50" />}
      </Btn>
      {track.type !== 'audio' && (
        <Btn icon size="sm" variant="ghost" title={track.hidden ? 'Show track' : 'Hide track'} onClick={() => update({ hidden: !track.hidden })}>
          {track.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 opacity-60" />}
        </Btn>
      )}
      {/* no picture or no sound: an empty slot, so each control stays in its own column */}
      {(track.type === 'audio' || !audioish) && <span className="st-track-gap" />}
      {audioish && (
        <Btn icon size="sm" variant="ghost" title={track.muted ? 'Unmute track' : 'Mute track'} onClick={() => update({ muted: !track.muted })}>
          {track.muted ? <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--s-danger)' }} /> : <Volume2 className="w-3.5 h-3.5 opacity-60" />}
        </Btn>
      )}
      <button type="button" role="checkbox" aria-checked={!!track.solo} aria-label="Solo track" className="st-solo-check" title={track.solo ? 'Solo is on: click to turn it off' : track.type === 'audio' ? 'Solo: hear only this track' : 'Solo: show and hear only this track'} onClick={() => update({ solo: !track.solo })}>
        <span className="st-solo-box" />
      </button>
      <div className="st-track-resize" title="Drag to resize the track · double-click to reset" onPointerDown={startResize} onDoubleClick={() => setView({ height: null, collapsed: false })} />
    </div>
  );
}

/** What the track holds; pointing at it turns it into "…", the track's options (also on right-click). */
function TrackIcon({ type, main, onMenu }) {
  const Icon = type === 'audio' ? AudioLines : main ? Film : Layers;
  return (
    <button type="button" className="st-track-kind" data-main={main || undefined} title="Track options" aria-label="Track options" aria-haspopup="menu" onClick={onMenu} onDoubleClick={(e) => e.stopPropagation()}>
      <Icon className="w-3 h-3 kind" />
      <MoreHorizontal className="w-3.5 h-3.5 more" />
    </button>
  );
}
