'use client';

/*
 * Explode text: a text layer becomes one text layer per line, word or character, each sitting
 * exactly where its letters were (the same font, style, timing, effects and animation), ready to
 * animate on its own. After Effects does this with scripts ("Decompose Text"); here it is a layer
 * command with a small dialog.
 *
 * Each piece is a copy of the layer with only its own text, its anchor moved so it lands on its
 * letters; then, unless the layer's scale or rotation is animated (moving the anchor would change
 * that motion), the anchor goes to the piece's own middle so it scales and turns on the spot.
 */
import { useState } from 'react';
import { create } from 'zustand';
import { useStudio } from '../store';
import { frameSize, textWithPath, valueAt, withWordsAt } from '../model';
import { textPieces } from '../engine/draw';
import { commitComp, compAt, dropEmptyTracks, duplicateLayers, newLayer, setParent, toCompTime } from './comp';
import { writeAnchor } from './anchor';
import { Btn, Modal } from '../components/ui';

const S = useStudio.getState;
const MAX_PIECES = 400;

export const EXPLODE_UNITS = [
  ['lines', 'Lines'],
  ['words', 'Words'],
  ['chars', 'Characters'],
];

/** The selected text layer of the open composition, or null. */
export function explodableText(st = S()) {
  if (!st.doc) return null;
  const comp = compAt(st.doc, st.compPath);
  const id = st.selection[st.selection.length - 1];
  const clip = id && comp.clips.find((c) => c.id === id);
  return clip?.kind === 'text' && clip.text?.content?.trim() ? clip : null;
}

const animated = (clip, keys) => keys.some((k) => clip.keyframes?.[k]?.length > 1);

/**
 * Explode text layer `id` of the open composition. opts: { unit: 'lines' | 'words' | 'chars',
 * keep (hide the original instead of deleting it), parent (parent the pieces to a new null),
 * stagger (frames between one piece's start and the next) }. Returns the new layers' ids.
 * For the AI assistant (agent: true): `path` is the composition, `time` a time in it (default the
 * layer's start); the user's selection stays, and what goes wrong is thrown instead of shown.
 */
export function explodeText(id, { unit = 'words', keep = true, parent = false, stagger = 0, agent = false, path: at, time } = {}) {
  const st = S();
  const say = (msg, kind) => {
    if (agent) throw new Error(msg);
    st.notify(msg, kind);
    return [];
  };
  const path = at || st.compPath;
  const comp = compAt(st.doc, path);
  const layer = comp.clips.find((c) => c.id === id);
  const src = withWordsAt(layer, (agent ? time ?? layer?.start : toCompTime(comp, st.time)) - (layer?.start || 0));
  if (src?.kind !== 'text') return agent ? say('That layer is not a text layer') : [];
  const { size, pieces } = textPieces(textWithPath(src), unit);
  if (pieces.length < 2) return say(pieces.length ? 'There is only one piece: nothing to split.' : 'The layer has no text to split.');
  if (pieces.length > MAX_PIECES) return say(`That makes ${pieces.length} layers. Split by words or lines instead (at most ${MAX_PIECES}).`, 'error');
  const { width: W, height: H } = frameSize(st.doc.settings);
  const fps = st.doc.settings.fps || 30;
  const t = agent ? (time ?? src.start) : toCompTime(comp, st.time);
  const lt = Math.max(0, Math.min(src.duration, t - src.start));
  const keepPivot = animated(src, ['scale', 'scaleY', 'rotation']);
  const onPath = pieces.some((p) => p.a);

  const ids = commitComp(path, (cd, here) => {
    const out = [];
    let nullId = null;
    if (parent) {
      // a null where the text is (as it is at the playhead): moving it moves every piece
      nullId = newLayer(cd, here, 'null', { start: src.start, end: src.start + src.duration });
      const n = cd.clips.find((c) => c.id === nullId);
      n.name = `${src.name || 'Text'} (pieces)`;
      n.parentId = src.parentId || null;
      n.transform = { ...n.transform, ...['x', 'y', 'scale', 'rotation'].reduce((o, k) => ({ ...o, [k]: valueAt(src, k, lt) }), {}) };
    }
    pieces.forEach((p, i) => {
      const [copyId] = duplicateLayers(cd, [id]);
      const c = cd.clips.find((x) => x.id === copyId);
      if (!c) return;
      c.name = p.text.trim().slice(0, 40);
      c.hidden = false;
      c.text = { ...c.text, content: p.text, runs: p.runs || null, size, box: false, list: null, path: null, ...(p.ws ? { wordSpacing: (c.text.wordSpacing || 0) + p.ws } : {}) };
      delete c.keyframes?.['text.content'];
      // the piece's middle sits where its letters were: the anchor moves by the opposite amount
      const ox = (p.x * H) / 1080 / W, oy = p.y / 1080;
      c.transform.ax = (c.transform.ax ?? 0) - ox;
      c.transform.ay = (c.transform.ay ?? 0) - oy;
      c.keyframes?.ax?.forEach((f) => (f.v -= ox));
      c.keyframes?.ay?.forEach((f) => (f.v -= oy));
      if (!keepPivot || onPath) writeAnchor(cd, copyId, structuredClone(c), { ax: 0, ay: 0, lt, W, H, keep: true });
      if (p.a) {
        c.transform.rotation = (c.transform.rotation ?? 0) + p.a;
        c.keyframes?.rotation?.forEach((f) => (f.v += p.a));
      }
      if (stagger > 0 && i > 0) {
        const off = Math.min((i * stagger) / fps, Math.max(0, c.duration - 1 / fps));
        c.start += off;
        c.duration -= off;
      }
      if (nullId) setParent(cd, copyId, nullId, t, W, H);
      out.push(copyId);
    });
    const o = cd.clips.find((c) => c.id === id);
    if (keep) o.hidden = true;
    else {
      // nothing else loses its parent or matte: they go to the first piece
      cd.clips = cd.clips.filter((c) => c.id !== id);
      dropEmptyTracks(cd, new Set([o.trackId]));
      for (const c of cd.clips) {
        if (c.parentId === id) c.parentId = out[0];
        if (c.matte?.id === id) c.matte = { ...c.matte, id: out[0] };
      }
    }
    return out;
  });
  if (ids?.length && !agent) {
    st.select(ids);
    st.notify(`Split into ${ids.length} layers${keep ? '; the original is hidden below them' : ''}.`);
  }
  return ids || [];
}

// ---- the dialog -----------------------------------------------------------------------------

const useAsk = create((set) => ({ id: null, open: (id) => set({ id }), close: () => set({ id: null }) }));

/** Open the Explode text dialog for the selected text layer. */
export function askExplodeText() {
  const clip = explodableText();
  if (!clip) return S().notify('Select a text layer first.', 'error');
  useAsk.getState().open(clip.id);
}

export function ExplodeTextHost() {
  const id = useAsk((s) => s.id);
  return id ? <ExplodeDialog key={id} id={id} /> : null;
}

const DEFAULTS = { unit: 'words', keep: true, parent: false, stagger: 0 };

function ExplodeDialog({ id }) {
  const saved = useStudio((s) => s.prefs.explodeText);
  const [o, setO] = useState(() => ({ ...DEFAULTS, ...(saved || {}) }));
  const set = (patch) => setO((cur) => ({ ...cur, ...patch }));
  const clip = useStudio((s) => (s.doc ? compAt(s.doc, s.compPath).clips.find((c) => c.id === id) : null));
  const counts = (() => {
    if (!clip?.text) return {};
    const out = {};
    for (const [u] of EXPLODE_UNITS) out[u] = textPieces(textWithPath(clip), u).pieces.length;
    return out;
  })();
  const onPath = !!clip?.text?.path && clip.text.path !== 'none';
  const unit = onPath ? 'chars' : o.unit;
  const n = counts[unit] || 0;
  const close = () => useAsk.getState().close();
  const run = () => {
    close();
    S().setPref('explodeText', { unit: o.unit, keep: o.keep, parent: o.parent, stagger: o.stagger });
    explodeText(id, { ...o, unit });
  };
  if (!clip) return null;

  return (
    <Modal
      title="Explode text"
      onClose={close}
      width={440}
      footer={
        <>
          <span className="pc-foot-note">{n} layer{n === 1 ? '' : 's'}</span>
          <span className="flex-1" />
          <Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={n < 2 || n > MAX_PIECES} onClick={run}>Explode</Btn>
        </>
      }
    >
      <div className="pc">
        <div className="pc-label">Split into</div>
        <div className="pc-cards" role="radiogroup" aria-label="Split into">
          {EXPLODE_UNITS.map(([u, label]) => {
            const on = unit === u;
            const off = onPath && u !== 'chars';
            return (
              <button key={u} type="button" role="radio" aria-checked={on} className="pc-card" data-on={on || undefined} disabled={off || counts[u] < 2}
                onClick={() => set({ unit: u })} title={off ? 'Text on a path splits into characters' : undefined}>
                <span className="pc-card-title">{label}</span>
                <span className="pc-card-dims">{counts[u] ?? 0} layer{counts[u] === 1 ? '' : 's'}</span>
              </button>
            );
          })}
        </div>
        {onPath && <p className="pc-note">Text on a path splits into characters, each turned along the path.</p>}
        {n > MAX_PIECES && <p className="pc-note">That is more than {MAX_PIECES} layers. Split by words or lines instead.</p>}

        <div className="pc-label">Options</div>
        <label className="pc-check">
          <input type="checkbox" checked={o.keep} onChange={(e) => set({ keep: e.target.checked })} />
          <span>Keep the original layer<em>Hidden below the pieces, to go back to. Off: it is deleted</em></span>
        </label>
        <label className="pc-check">
          <input type="checkbox" checked={o.parent} onChange={(e) => set({ parent: e.target.checked })} />
          <span>Parent the pieces to a new null<em>Move, scale or turn them all together</em></span>
        </label>
        <div className="pc-row">
          <span className="pc-row-label">Stagger</span>
          <label className="pc-px">
            <input inputMode="numeric" aria-label="Frames between pieces" value={String(o.stagger)}
              onChange={(e) => set({ stagger: Math.min(120, parseInt(e.target.value.replace(/[^\d]/g, '') || '0', 10)) })} />
            <em>frames</em>
          </label>
          <span className="pc-hint">each piece starts this much after the one before</span>
        </div>
      </div>
    </Modal>
  );
}
