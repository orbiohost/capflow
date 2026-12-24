'use client';
/*
 * History panel: every undo step, oldest first, named by what changed ("Added Title", "Color:
 * Clip 2", "Moved 3 clips"…). Click a step to go back (or forward) to it: that is undo / redo
 * repeated, so nothing is lost until you make a new edit from an earlier step.
 * Above them: checkpoints, saved states kept in the account (Checkpoints.jsx).
 * Names come from comparing each snapshot with the one before (cached per snapshot).
 */
import { useEffect, useMemo, useRef } from 'react';
import { History } from 'lucide-react';
import { useStudio } from '../store';
import { Checkpoints } from './Checkpoints';

const S = useStudio.getState;
const names = new WeakMap(); // snapshot -> its step name

const FIELD_NAMES = [
  ['color', 'Colour'], ['audio', 'Audio'], ['text', 'Text'], ['transform', 'Transform'], ['keyframes', 'Keyframes'],
  ['effects', 'Effects'], ['gfx', 'Effects'], ['mask', 'Mask'], ['masks', 'Mask'], ['crop', 'Crop'], ['speed', 'Speed'],
  ['shape', 'Shape'], ['fill', 'Fill'], ['chroma', 'Chroma key'], ['transitionIn', 'Transition'], ['transitionOut', 'Transition'],
  ['label', 'Label'], ['name', 'Rename'], ['hidden', 'Visibility'], ['locked', 'Lock'],
];
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const plural = (n, one) => (n === 1 ? one : `${n} ${one.toLowerCase()}s`);
const nameOf = (c) => c.name || c.text?.content?.slice(0, 24) || c.kind;

/** What turned snapshot `a` into `b`. */
function describe(a, b) {
  if (!a) return 'Opened';
  if (names.has(b)) return names.get(b);
  let out = 'Edit';
  // every commit copies the whole document, so compare content, clip by clip
  const before = new Map(a.clips.map((c) => [c.id, c]));
  const after = new Map(b.clips.map((c) => [c.id, c]));
  const added = b.clips.filter((c) => !before.has(c.id));
  const removed = a.clips.filter((c) => !after.has(c.id));
  const changed = b.clips.filter((c) => before.has(c.id) && !same(before.get(c.id), c));
  if (added.length || removed.length || changed.length) {
    if (added.length && removed.length && !changed.length) out = added.length === 1 && removed.length === 1 ? `Replaced ${nameOf(removed[0])}` : 'Split / replace';
    else if (added.length && changed.length && !removed.length) out = added.length === 1 ? `Split ${nameOf(changed[0])}` : `Added ${plural(added.length, 'Clip')}`;
    else if (added.length) out = added.length === 1 ? `Added ${nameOf(added[0])}` : `Added ${plural(added.length, 'Clip')}`;
    else if (removed.length) out = removed.length === 1 ? `Deleted ${nameOf(removed[0])}` : `Deleted ${plural(removed.length, 'Clip')}`;
    else {
      const c = changed[0], p = before.get(c.id);
      const moved = changed.every((x) => { const o = before.get(x.id); return o.start !== x.start || o.trackId !== x.trackId; });
      const trimmed = changed.every((x) => { const o = before.get(x.id); return o.duration !== x.duration || o.in !== x.in; });
      if (moved && !trimmed) out = changed.length === 1 ? `Moved ${nameOf(c)}` : `Moved ${plural(changed.length, 'Clip')}`;
      else if (trimmed) out = changed.length === 1 ? `Trimmed ${nameOf(c)}` : `Trimmed ${plural(changed.length, 'Clip')}`;
      else {
        const field = FIELD_NAMES.find(([k]) => !same(p[k], c[k]));
        out = `${field ? field[1] : 'Changed'}: ${changed.length === 1 ? nameOf(c) : plural(changed.length, 'Clip')}`;
      }
    }
  } else if (!same(a.tracks, b.tracks)) {
    if (a.tracks.length !== b.tracks.length) out = b.tracks.length > a.tracks.length ? 'Added track' : 'Deleted track';
    else {
      const i = b.tracks.findIndex((t, k) => !same(t, a.tracks[k]));
      const t = b.tracks[i], p = a.tracks[i];
      out = p.volume !== t.volume || p.pan !== t.pan ? `Mixer: ${t.name || 'track'}` : p.muted !== t.muted ? (t.muted ? 'Muted track' : 'Unmuted track') : p.solo !== t.solo || !!p.audioSolo !== !!t.audioSolo ? 'Solo' : 'Track settings';
    }
  } else if (!same(a.markers, b.markers)) {
    out = (b.markers?.length || 0) > (a.markers?.length || 0) ? 'Added marker' : (b.markers?.length || 0) < (a.markers?.length || 0) ? 'Deleted marker' : 'Edited marker';
  } else if (!same(a.settings, b.settings)) {
    out = a.settings.masterVolume !== b.settings.masterVolume ? 'Master volume' : 'Project settings';
  } else if (!same(a.captions, b.captions)) out = 'Captions';
  else if (!same(a.media, b.media)) out = 'Media';
  names.set(b, out);
  return out;
}

export function HistoryPanel() {
  return (
    <>
      <Checkpoints />
      <Steps />
    </>
  );
}

function Steps() {
  const past = useStudio((s) => s.past);
  const doc = useStudio((s) => s.doc);
  const future = useStudio((s) => s.future);
  const states = useMemo(() => [...past, doc, ...future], [past, doc, future]);
  const here = past.length;
  const steps = useMemo(() => states.map((d, i) => describe(states[i - 1], d)), [states]);

  // keep the current step in view
  const box = useRef(null);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [here]);
  const go = (i) => {
    const n = i - here;
    for (let k = 0; k < Math.abs(n); k++) (n < 0 ? S().undo : S().redo)();
  };

  if (states.length <= 1) {
    return (
      <div className="st-es-empty">
        <History className="w-6 h-6" />
        <p>Your edits show up here. Click one to go back to it.</p>
      </div>
    );
  }
  return (
    <div ref={box} className="st-hist" role="listbox" aria-label="History">
      {steps.map((label, i) => (
        <button
          key={i}
          type="button"
          role="option"
          aria-selected={i === here}
          className="st-hist-row"
          data-future={i > here || undefined}
          onClick={() => go(i)}
          title={i > here ? 'Redo up to here' : i < here ? 'Undo back to here' : 'Where you are'}
        >
          <span className="st-hist-n">{i}</span>
          <span className="st-hist-label">{label}</span>
        </button>
      ))}
    </div>
  );
}
