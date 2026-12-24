'use client';
/*
 * Sound of the selected clips: the one place for it. A type first (Dialogue, Music, SFX, Ambience:
 * it decides the loudness Auto-match aims for and what ducks under what), then volume and fades,
 * voice, equalizer and mix. With several clips selected, every change goes to all that have sound.
 */
import { useState } from 'react';
import { AudioLines, Gauge, Loader2, MessageSquareText, Music2, Pencil, Trees, X, Zap } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { clipEnd, uid, valueAt } from '../../model';
import * as ops from '../../ops';
import { edit, runTask } from '../../actions';
import { VOICE_EFFECTS } from '../../engine/catalog';
import { detectBeats } from '../../engine/audio';
import { LOUDNESS_TARGETS, clipLoudness } from '../../engine/loudness';
import { getAudioBuffer } from '../../media';
import { MADE_WITH, fillFrom, useSound } from '../../audio/soundStore';
import { useT } from '../../i18n';
import { findClip, localTime } from '../../scope';
import { Btn, Select, Slider } from '../ui';
import { keyframeNav } from './common';
import { Card, SwitchRow } from './controls';

const TYPES = [
  ['voice', 'Dialogue', MessageSquareText, 'Speech: interviews, voice-over, vlogs'],
  ['music', 'Music', Music2, 'Songs and music beds'],
  ['sfx', 'SFX', Zap, 'Sound effects: whooshes, hits, clicks'],
  ['ambience', 'Ambience', Trees, 'Room tone, crowd, nature, city'],
];
const EQ_PRESETS = [
  ['', 'Choose…'],
  ['podcast', 'Podcast voice (warm, present)'],
  ['clear', 'Clearer speech (less mud)'],
  ['phone', 'Thin out boomy mic'],
  ['bright', 'Brighter, more air'],
  ['flat', 'Flat (no change)'],
];
const EQ_VALUES = { podcast: { low: 2, mid: 1.5, high: 1 }, clear: { low: -3, mid: 2, high: 1.5 }, phone: { low: -6, mid: 0, high: 0 }, bright: { low: 0, mid: 0, high: 3.5 }, flat: { low: 0, mid: 0, high: 0 } };
const PERCENT = Object.assign((v) => `${Math.round(v * 100)}`, { parse: (n) => n / 100 });

const audible = (c) => !!c && (c.kind === 'audio' || (c.kind === 'video' && !c.audioDetached)) && !!c.mediaId;

/** The inspected clip, then the other selected clips with sound. */
function soundClips(doc, selection, clip) {
  return [clip, ...selection.filter((id) => id !== clip.id).map((id) => findClip(doc, id)).filter(audible)];
}

export function AudioTab({ clip, local }) {
  const t = useT();
  const count = useStudio((s) => soundClips(s.doc, s.selection, clip).length);
  const role = useStudio((s) => {
    const roles = new Set(soundClips(s.doc, s.selection, clip).map((c) => c.audio?.role || 'auto'));
    return roles.size === 1 ? [...roles][0] : 'mixed';
  });
  const a = clip.audio;
  /** Change every selected sound clip in one undo step. */
  const all = (fn, key) => {
    const s = useStudio.getState();
    const ids = soundClips(s.doc, s.selection, clip).map((c) => c.id);
    s.commit((d) => {
      for (const id of ids) {
        const c = findClip(d, id);
        if (c?.audio) fn(c, d);
      }
    }, key ? `${ids.join(',')}:audio.${key}` : undefined);
  };
  const set = (k, v) => all((c) => (c.audio[k] = v), k);
  // with volume keyframes the value is set at the playhead, like any animated slider
  const setVolume = (v) => all((c, d) => ops.setAnimated(d, c.id, 'volume', v, Math.max(0, Math.min(c.duration, localTime(c)))), 'volume');
  const setEq = (k, v) => all((c) => (c.audio.eq = { ...c.audio.eq, [k]: v }), `eq.${k}`);

  const beats = () =>
    runTask('Detecting beats', async () => {
      const buf = await getAudioBuffer(clip.mediaId);
      if (!buf) throw new Error('This clip has no audio');
      const times = detectBeats(buf)
        .map((src) => clip.start + (src - clip.in) / clip.speed)
        .filter((tt) => tt >= clip.start && tt <= clipEnd(clip));
      useStudio.getState().commit((d) => {
        for (const tt of times) d.markers.push({ id: uid('mk_'), time: tt, label: 'Beat', color: '#ffd60a' });
      });
      useStudio.getState().notify(`Added ${times.length} beat markers`);
    });

  return (
    <div className="st-cards">
      {count === 1 && <MadeHere clip={clip} />}
      <Card id="audio.type" defaultOpen title={count > 1 ? `${t('Type')} · ${count} clips` : t('Type')} info="What this sound is. Auto-match then sets the volume to the usual loudness for it, and music can dip under dialogue." actions={role !== 'auto' && (
        <Btn size="sm" variant="ghost" title="Clear the audio type" onClick={() => set('role', 'auto')}><X className="w-3.5 h-3.5" />{t('Clear')}</Btn>
      )}>
        <div className="st-es-types" role="radiogroup" aria-label={t('Audio type')}>
          {TYPES.map(([id, label, Icon, tip]) => (
            <button key={id} type="button" role="radio" aria-checked={role === id} className="st-es-type" title={tip} onClick={() => set('role', id)}>
              <Icon className="w-5 h-5" />
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
        {role === 'mixed' && <p className="st-hint">The selected clips have different types. Pick one to set them all.</p>}
        <AutoMatch clip={clip} role={role} />
      </Card>
      <Card id="audio.volume" title={t('Volume')} defaultOpen>
        <Slider label={t('Volume')} value={valueAt(clip, 'volume', local)} min={0} max={4} step={0.01} format={PERCENT} suffix="%" rest={1} onChange={setVolume} keyframe={keyframeNav(clip, 'volume', local)} />
        <Slider label={t('Fade in')} value={a.fadeIn} min={0} max={Math.min(10, clip.duration / 2)} step={0.05} suffix="s" onChange={(v) => set('fadeIn', v)} />
        <Slider label={t('Fade out')} value={a.fadeOut} min={0} max={Math.min(10, clip.duration / 2)} step={0.05} suffix="s" onChange={(v) => set('fadeOut', v)} />
        {clip.kind === 'video' && !clip.audioDetached && <Btn size="sm" className="self-start" onClick={edit.detachAudio}><AudioLines className="w-3.5 h-3.5" />{t('Detach audio')}</Btn>}
      </Card>
      <Card id="audio.voice" title={t('Voice')} defaultOpen>
        <SwitchRow label="Noise reduction" info="Filters hum and rumble" checked={!!a.denoise} onChange={(v) => set('denoise', v)} />
        <SwitchRow label="Voice enhance" info="More presence, and an even loudness" checked={!!a.enhance} onChange={(v) => set('enhance', v)} />
        <Slider label="Pitch" value={a.pitch || 0} min={-12} max={12} step={1} suffix=" st" onChange={(v) => set('pitch', v)} />
        <Select label="Voice effect" value={a.voice} onChange={(v) => set('voice', v)} options={VOICE_EFFECTS} />
      </Card>
      <Card id="audio.equalizer" title={t('Equalizer')} defaultOpen>
        <Select label="Preset" value="" onChange={(v) => v && all((c) => (c.audio.eq = { ...EQ_VALUES[v] }))} options={EQ_PRESETS} />
        {[['low', 'Low'], ['mid', 'Mid'], ['high', 'High']].map(([k, label]) => (
          <Slider key={k} label={label} value={a.eq?.[k] || 0} min={-12} max={12} step={0.5} suffix=" dB" onChange={(v) => setEq(k, v)} />
        ))}
      </Card>
      <Card id="audio.mix" title={t('Mix')} defaultOpen>
        <SwitchRow label="Duck under voice" info="Goes quieter by itself when someone speaks" checked={!!a.duck} onChange={(v) => set('duck', v)} />
        <Btn size="sm" className="self-start" onClick={beats}>{t('Detect beats')} → markers</Btn>
      </Card>
    </div>
  );
}

/** A sound made on the Sound panel (or by an AI assistant) can be changed: the panel opens filled in. */
function MadeHere({ clip }) {
  const t = useT();
  const made = useStudio((s) => s.doc.media.find((m) => m.id === clip.mediaId)?.made);
  if (!MADE_WITH[made?.tool]) return null;
  const change = () => {
    const s = useStudio.getState();
    fillFrom(made);
    useSound.setState({ editing: { projectId: s.doc.id, clipId: clip.id, name: clip.name } });
    s.showPanel('sound');
  };
  return (
    <div className="st-made">
      <span className="flex-1 min-w-0">
        <span className="block truncate font-medium">{t(MADE_WITH[made.tool])}</span>
        {made.tool === 'voice' && <span className="block truncate" style={{ color: 'var(--s-dim)' }}>{made.text}</span>}
      </span>
      <Btn size="sm" onClick={change}><Pencil className="w-3.5 h-3.5" />{t('Change and make again')}</Btn>
    </div>
  );
}

/** Set the volume of every selected sound clip to the loudness its type usually has. */
function AutoMatch({ clip, role }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const run = async () => {
    setBusy(true);
    setReport(null);
    const lines = [];
    const s = useStudio.getState();
    try {
      const changes = [];
      for (const c of soundClips(s.doc, s.selection, clip)) {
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
            const c = findClip(d, id);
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
  if (role === 'auto') return null;
  return (
    <>
      <div className="flex items-center gap-2">
        <Btn size="sm" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5" />}{t('Auto-match loudness')}
        </Btn>
        {LOUDNESS_TARGETS[role] != null && <span className="st-hint">to {LOUDNESS_TARGETS[role]} LUFS</span>}
      </div>
      {report && <ul className="st-es-report">{report.map((l) => <li key={l}>{l}</li>)}</ul>}
    </>
  );
}
