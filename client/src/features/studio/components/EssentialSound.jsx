'use client';
/*
 * Essential Sound: tag the selected clips as Dialogue, Music, SFX or Ambience, then get the few
 * controls that type needs. Everything maps onto the clip's own audio settings (clip.audio), so the
 * Audio tab and the mix stay the single source of truth.
 *   Dialogue  loudness auto-match, noise reduction, speech enhance, EQ presets, voice effect
 *   Music     loudness auto-match, ducking under dialogue, fades
 *   SFX       loudness auto-match, fades
 *   Ambience  loudness auto-match, ducking
 */
import { useState } from 'react';
import { MessageSquareText, Music2, Zap, Trees, Gauge, Loader2, X } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { CAPTIONS_ID } from '../captions';
import { LOUDNESS_TARGETS, clipLoudness } from '../engine/loudness';
import { Btn, Section, Slider, Toggle, Select } from './ui';

const TYPES = [
  ['voice', 'Dialogue', MessageSquareText, 'Speech: interviews, voice-over, vlogs'],
  ['music', 'Music', Music2, 'Songs and music beds'],
  ['sfx', 'SFX', Zap, 'Sound effects: whooshes, hits, clicks'],
  ['ambience', 'Ambience', Trees, 'Room tone, crowd, nature, city'],
];
const EQ_PRESETS = [
  ['', 'Keep as is'],
  ['podcast', 'Podcast voice (warm, present)'],
  ['clear', 'Clearer speech (less mud)'],
  ['phone', 'Thin out boomy mic'],
  ['bright', 'Brighter, more air'],
];
const EQ_VALUES = { podcast: { low: 2, mid: 1.5, high: 1 }, clear: { low: -3, mid: 2, high: 1.5 }, phone: { low: -6, mid: 0, high: 0 }, bright: { low: 0, mid: 0, high: 3.5 } };
const AUDIBLE = (c) => (c.kind === 'audio' || (c.kind === 'video' && !c.audioDetached)) && c.mediaId;

function useSelectedAudio() {
  return useStudio((s) => {
    const ids = s.selection.filter((id) => id !== CAPTIONS_ID);
    return s.doc.clips.filter((c) => ids.includes(c.id) && AUDIBLE(c));
  });
}

/** Change every selected sound clip in one undo step. */
const setAll = (ids, fn, key) =>
  useStudio.getState().commit((d) => {
    for (const c of d.clips) if (ids.includes(c.id)) fn(c);
  }, key ? `es:${ids.join(',')}:${key}` : undefined);

export function EssentialSound() {
  const clips = useSelectedAudio();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  if (!clips.length) {
    return (
      <div className="st-es-empty">
        <Gauge className="w-6 h-6" />
        <p>Select one or more clips with sound to tag them as Dialogue, Music, SFX or Ambience.</p>
      </div>
    );
  }
  const ids = clips.map((c) => c.id);
  const roles = [...new Set(clips.map((c) => c.audio?.role || 'auto'))];
  const role = roles.length === 1 ? roles[0] : 'mixed';
  const a = clips[0].audio || {};
  const set = (k, v) => setAll(ids, (c) => (c.audio[k] = v), k);

  const autoMatch = async () => {
    setBusy(true);
    setReport(null);
    const lines = [];
    try {
      const changes = [];
      for (const c of clips) {
        const target = LOUDNESS_TARGETS[c.audio?.role] ?? LOUDNESS_TARGETS.voice;
        const lufs = await clipLoudness(c);
        if (lufs == null || !Number.isFinite(lufs)) {
          lines.push(`${c.name || 'Clip'}: silent, left as is`);
          continue;
        }
        // volume is linear (1 = unity); the clip measures `lufs` at unity
        // at most +12 dB: more would mostly lift noise (and clip); say so when the limit is hit
        const want = Math.pow(10, (target - lufs) / 20);
        const vol = Math.max(0.02, Math.min(4, want));
        const dB = 20 * Math.log10(vol);
        changes.push([c.id, vol]);
        lines.push(`${c.name || 'Clip'}: ${lufs.toFixed(1)} → ${(lufs + dB).toFixed(1)} LUFS (${dB >= 0 ? '+' : ''}${dB.toFixed(1)} dB)${vol < want ? ', limited to +12 dB: the recording is very quiet' : ''}`);
      }
      if (changes.length) {
        useStudio.getState().commit((d) => {
          for (const [id, vol] of changes) {
            const c = d.clips.find((x) => x.id === id);
            if (!c) continue;
            // a keyframed volume would fight the match: scale its keys by the same amount
            if (c.keyframes?.volume?.length) {
              const k = vol / (c.audio.volume || 1);
              c.keyframes.volume = c.keyframes.volume.map((f) => ({ ...f, v: f.v * k }));
            }
            c.audio.volume = vol;
          }
        });
      }
      setReport(lines);
    } catch (e) {
      useStudio.getState().notify(`Couldn't measure loudness: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="st-es">
      <Section title={clips.length > 1 ? `${clips.length} clips` : clips[0].name || 'Clip'} right={role !== 'auto' && role !== 'mixed' && (
        <Btn size="sm" variant="ghost" title="Clear the audio type" onClick={() => set('role', 'auto')}><X className="w-3.5 h-3.5" />Clear type</Btn>
      )}>
        <div className="st-es-types" role="radiogroup" aria-label="Audio type">
          {TYPES.map(([id, label, Icon, tip]) => (
            <button key={id} type="button" role="radio" aria-checked={role === id} className="st-es-type" title={tip} onClick={() => set('role', id)}>
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {role === 'mixed' && <p className="st-hint mt-2">The selected clips have different types. Pick one to set them all.</p>}
      </Section>

      {(role === 'voice' || role === 'music' || role === 'sfx' || role === 'ambience') && (
        <Section title="Loudness">
          <div className="flex items-center gap-2">
            <Btn size="sm" onClick={autoMatch} disabled={busy}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5" />}Auto-match
            </Btn>
            <span className="st-hint">to {LOUDNESS_TARGETS[role]} LUFS</span>
          </div>
          {report && <ul className="st-es-report">{report.map((l) => <li key={l}>{l}</li>)}</ul>}
          <Slider label="Clip volume" value={a.volume ?? 1} min={0} max={4} step={0.01} format={Object.assign((v) => `${v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-∞'}`, { parse: (n) => Math.pow(10, n / 20) })} suffix=" dB" onChange={(v) => set('volume', v)} />
        </Section>
      )}

      {role === 'voice' && (
        <>
          <Section title="Repair">
            <Toggle label="Reduce noise (hum, hiss, rumble)" checked={!!a.denoise} onChange={(v) => set('denoise', v)} />
          </Section>
          <Section title="Clarity">
            <Toggle label="Enhance speech (presence + gentle compression)" checked={!!a.enhance} onChange={(v) => set('enhance', v)} />
            <Select label="EQ" value="" onChange={(v) => v && setAll(ids, (c) => (c.audio.eq = { ...EQ_VALUES[v] }))} options={EQ_PRESETS} />
          </Section>
        </>
      )}

      {(role === 'music' || role === 'ambience') && (
        <Section title="Ducking">
          <Toggle label="Duck under dialogue (lower it while someone speaks)" checked={!!a.duck} onChange={(v) => set('duck', v)} />
        </Section>
      )}

      {role !== 'auto' && role !== 'mixed' && (
        <Section title="Fades">
          <Slider label="Fade in" value={a.fadeIn || 0} min={0} max={5} step={0.05} suffix="s" onChange={(v) => set('fadeIn', v)} />
          <Slider label="Fade out" value={a.fadeOut || 0} min={0} max={5} step={0.05} suffix="s" onChange={(v) => set('fadeOut', v)} />
        </Section>
      )}
    </div>
  );
}
