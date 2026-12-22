'use client';
/*
 * Audio Track Mixer: a channel strip per track that makes sound (A1, A2… then video tracks with
 * sound), and the master. Each strip: pan, fader (dB), live peak meter, mute / solo.
 * Faders write track.volume / track.pan / settings.masterVolume (dB); the live mix follows them
 * without restarting playback (engine/audio.js applyMix), and export uses the same buses.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Gauge, Loader2 } from 'lucide-react';
import { useStudio } from '../store';
import { getPlayer } from '../engine/player';
import { audibleClips } from '../engine/audio';
import { LOUDNESS_TARGETS, mixLoudness } from '../engine/loudness';

const MIN_DB = -60;
const MAX_DB = 12;
const fmtDb = (db) => (db <= MIN_DB ? '-∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`);
const S = useStudio.getState;

/** Tracks that carry sound (muted or not), labelled the way the timeline labels them. */
function useStrips() {
  const doc = useStudio((s) => s.doc);
  const { tracks, clips, media } = doc;
  return useMemo(() => {
    // what would sound with every top-level track un-muted: those tracks get a strip
    const open = { ...doc, tracks: tracks.map((t) => ({ ...t, muted: false, solo: false, audioSolo: false })) };
    const sounding = new Set(audibleClips(open).map((i) => i.bus));
    const audio = tracks.filter((t) => t.type === 'audio');
    const video = tracks.filter((t) => t.type !== 'audio');
    return [
      ...audio.map((t, i) => ({ track: t, code: `A${i + 1}` })),
      ...video.map((t, i) => ({ track: t, code: `V${video.length - i}` })).filter((x) => sounding.has(x.track.id)).reverse(),
    ];
  }, [tracks, clips, media]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Peak meters for every strip, read from the live mix ~30 times a second, with a falling peak hold. */
function useLevels(ids) {
  const [levels, setLevels] = useState({});
  const hold = useRef({});
  useEffect(() => {
    let raf = 0, last = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 33) return;
      last = now;
      const audio = getPlayer()?.audio;
      const playing = S().playing;
      const tl = playing && audio ? audio.trackLevels() : {};
      const [l, r] = playing && audio ? audio.levels() : [-Infinity, -Infinity];
      const out = {};
      for (const id of [...ids, 'master']) {
        const v = id === 'master' ? Math.max(l, r) : tl[id] ?? -Infinity;
        const h = hold.current[id] || { v: -Infinity, t: 0 };
        if (v >= h.v || now - h.t > 1200) hold.current[id] = { v: Math.max(v, h.v - 0.6), t: v >= h.v ? now : h.t };
        out[id] = { v, peak: hold.current[id].v };
      }
      setLevels(out);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return levels;
}

function Meter({ level }) {
  const pct = (db) => (Number.isFinite(db) ? Math.max(0, Math.min(1, (db - MIN_DB) / -MIN_DB)) * 100 : 0);
  const v = level?.v ?? -Infinity, p = level?.peak ?? -Infinity;
  return (
    <div className="st-mx-meter" aria-hidden="true">
      <div className="st-mx-meter-fill" style={{ clipPath: `inset(${100 - pct(v)}% 0 0 0)` }} />
      {Number.isFinite(p) && <div className="st-mx-meter-peak" data-clip={p > -0.5 || undefined} style={{ bottom: `${pct(p)}%` }} />}
    </div>
  );
}

function Strip({ code, name, db, pan, muted, solo, level, onDb, onPan, onMute, onSolo, master }) {
  return (
    <div className="st-mx-strip" data-master={master || undefined}>
      <div className="st-mx-name" title={name}>{code}</div>
      {master ? (
        <div className="st-mx-pan-spacer" />
      ) : (
        <input
          type="range" className="st-mx-pan" min={-100} max={100} step={1} value={pan || 0}
          title={`Pan ${pan ? (pan < 0 ? `L ${-pan}` : `R ${pan}`) : 'centre'} (double-click: centre)`}
          aria-label={`${code} pan`}
          onChange={(e) => onPan(Number(e.target.value))}
          onDoubleClick={() => onPan(0)}
        />
      )}
      <div className="st-mx-body">
        <input
          type="range" className="st-mx-fader" min={MIN_DB} max={MAX_DB} step={0.1} value={Math.max(MIN_DB, db)}
          aria-label={`${code} volume`} title="Volume (double-click: 0 dB)"
          onChange={(e) => onDb(Number(e.target.value))}
          onDoubleClick={() => onDb(0)}
        />
        <Meter level={level} />
      </div>
      <div className="st-mx-db">{fmtDb(db)}</div>
      {!master && (
        <div className="st-mx-ms">
          <button type="button" aria-pressed={!!muted} data-k="m" title="Mute" onClick={onMute}>M</button>
          <button type="button" aria-pressed={!!solo} data-k="s" title="Solo: hear only soloed tracks" onClick={onSolo}>S</button>
        </div>
      )}
      <div className="st-mx-label" title={name}>{name}</div>
    </div>
  );
}

export function AudioMixer() {
  const strips = useStrips();
  const masterDb = useStudio((s) => s.doc.settings?.masterVolume ?? 0);
  const levels = useLevels(strips.map((s) => s.track.id));
  const [busy, setBusy] = useState(false);
  const setTrack = (id, changes, key) => S().commit((d) => Object.assign(d.tracks.find((t) => t.id === id), changes), key);

  const normalize = async () => {
    setBusy(true);
    try {
      const lufs = await mixLoudness(S().doc);
      if (lufs == null || !Number.isFinite(lufs)) return S().notify('The mix is silent: nothing to normalize', 'error');
      const target = LOUDNESS_TARGETS.mix;
      const next = Math.max(MIN_DB, Math.min(MAX_DB, masterDb + (target - lufs)));
      S().commit((d) => (d.settings.masterVolume = Math.round(next * 10) / 10));
      S().notify(`Mix was ${lufs.toFixed(1)} LUFS: master set to ${fmtDb(next)} dB for ${target} LUFS`);
    } catch (e) {
      S().notify(`Couldn't measure the mix: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="st-mx">
      <div className="st-mx-bar">
        <span className="st-hint">{strips.length ? 'Faders are dB; double-click to reset.' : 'No tracks with sound yet.'}</span>
        <button type="button" className="st-btn sm" onClick={normalize} disabled={busy} title={`Measure the whole mix and set the master so it plays at ${LOUDNESS_TARGETS.mix} LUFS (YouTube, Instagram, TikTok)`}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5" />}Normalize to {LOUDNESS_TARGETS.mix} LUFS
        </button>
      </div>
      <div className="st-mx-strips">
        {strips.map(({ track, code }) => (
          <Strip
            key={track.id}
            code={code}
            name={track.name || code}
            db={track.volume ?? 0}
            pan={track.pan ?? 0}
            muted={track.muted}
            solo={track.solo || track.audioSolo}
            level={levels[track.id]}
            onDb={(v) => setTrack(track.id, { volume: Math.round(v * 10) / 10 }, `mx:${track.id}:vol`)}
            onPan={(v) => setTrack(track.id, { pan: v }, `mx:${track.id}:pan`)}
            onMute={() => setTrack(track.id, { muted: !track.muted })}
            onSolo={() => {
              // on a track with a picture, solo its sound only: the canvas keeps every layer
              if (track.solo || track.audioSolo) setTrack(track.id, { solo: false, audioSolo: false });
              else setTrack(track.id, track.type === 'audio' ? { solo: true } : { audioSolo: true });
            }}
          />
        ))}
        <div className="st-mx-sep" />
        <Strip
          master
          code="Master"
          name="Mix"
          db={masterDb}
          level={levels.master}
          onDb={(v) => S().commit((d) => (d.settings.masterVolume = Math.round(v * 10) / 10), 'mx:master')}
        />
      </div>
    </div>
  );
}
