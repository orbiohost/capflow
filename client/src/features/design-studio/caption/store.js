/*
 * State of the caption designer: the design being edited, its card details, the selection,
 * playback and undo / redo. Edits go through `edit(fn)` which works on a draft copy, so
 * every change is one undo step; slider drags pass `{ merge: key }` to collapse into one.
 */
import { create } from 'zustand';
import { designStyle, makePlate, makeTrack, makeWordStyle, motionFromPreset } from '@capflow/shared';

const MAX_HISTORY = 120;
const clone = (v) => structuredClone(v);

export const useDesigner = create((set, get) => ({
  id: null,
  meta: null, // { name, description, category, tags, mood }
  design: null,
  status: 'draft',
  version: 0,
  updatedAt: null,
  dirty: false,
  saving: false,
  error: null,

  // selection: { kind: 'design' | 'wordStyle' | 'plate' | 'motion', id } plus a keyframe in the selected track
  selection: { kind: 'design', id: null },
  keyIndex: null,
  hoverWord: null,
  pickedWord: null, // { index, text, styles } clicked on the stage

  // playback, in sample seconds
  time: 0.9,
  playing: false,
  loop: true,
  sampleTags: {}, // wordIndex -> style id, to preview "tagged" styles

  past: [],
  future: [],
  mergeKey: null,
  mergeAt: 0,

  load(entry) {
    set({
      id: entry.id,
      meta: { name: entry.name, description: entry.description || '', category: entry.category || 'creator', tags: entry.tags || [], mood: entry.mood?.length === 2 ? entry.mood : ['#0a0a0a', '#3a3a3a'] },
      design: entry.design,
      status: entry.status,
      version: entry.version,
      updatedAt: entry.updatedAt,
      dirty: false,
      past: [],
      future: [],
      selection: { kind: 'design', id: null },
      keyIndex: null,
      error: null,
    });
  },

  /** fn(draftDesign, draftMeta) mutates copies; one undo step (or merged by key within 600 ms). */
  edit(fn, { merge } = {}) {
    const s = get();
    const design = clone(s.design);
    const meta = clone(s.meta);
    fn(design, meta);
    const now = Date.now();
    const merging = merge && s.mergeKey === merge && now - s.mergeAt < 600;
    const past = merging ? s.past : [...s.past, { design: s.design, meta: s.meta }].slice(-MAX_HISTORY);
    set({ design, meta, past, future: [], dirty: true, mergeKey: merge || null, mergeAt: now });
  },

  undo() {
    const s = get();
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    set({ ...prev, past: s.past.slice(0, -1), future: [{ design: s.design, meta: s.meta }, ...s.future], dirty: true, mergeKey: null });
  },
  redo() {
    const s = get();
    const next = s.future[0];
    if (!next) return;
    set({ ...next, future: s.future.slice(1), past: [...s.past, { design: s.design, meta: s.meta }], dirty: true, mergeKey: null });
  },

  select(kind, id = null) {
    set({ selection: { kind, id }, keyIndex: null });
  },
  selectKey(i) {
    set({ keyIndex: i });
  },

  setTime: (time) => set({ time: Math.max(0, time) }),
  setPlaying: (playing) => set({ playing }),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  setHoverWord: (hoverWord) => set({ hoverWord }),
  pickWord: (pickedWord) => set({ pickedWord }),
  setSampleTag: (index, styleId) =>
    set((s) => {
      const sampleTags = { ...s.sampleTags };
      if (styleId) sampleTags[index] = styleId;
      else delete sampleTags[index];
      return { sampleTags };
    }),

  // ---- structural edits ----

  addWordStyle(over) {
    const ws = makeWordStyle(over);
    get().edit((d) => d.wordStyles.push(ws));
    get().select('wordStyle', ws.id);
    return ws;
  },
  addPlate(over) {
    const p = makePlate(over);
    get().edit((d) => d.plates.push(p));
    get().select('plate', p.id);
  },
  addMotion(presetId) {
    const tr = presetId ? motionFromPreset(presetId) : makeTrack();
    if (!tr) return;
    get().edit((d) => d.motion.push(tr));
    get().select('motion', tr.id);
  },
  remove(kind, id) {
    const key = { wordStyle: 'wordStyles', plate: 'plates', motion: 'motion' }[kind];
    if (!key) return;
    get().edit((d) => {
      if (key === 'wordStyles' && d.wordStyles.length <= 1) return;
      d[key] = d[key].filter((x) => x.id !== id);
      if (key === 'wordStyles') for (const m of d.motion) m.wordStyles = m.wordStyles.filter((w) => w !== id);
    });
    get().select('design');
  },
  duplicate(kind, id) {
    const key = { wordStyle: 'wordStyles', plate: 'plates', motion: 'motion' }[kind];
    const src = get().design[key].find((x) => x.id === id);
    if (!src) return;
    const copy = { ...clone(src), id: `${src.id}-copy`.slice(0, 36) + Math.random().toString(36).slice(2, 4), name: `${src.name} copy`.slice(0, 40) };
    get().edit((d) => d[key].splice(d[key].findIndex((x) => x.id === id) + 1, 0, copy));
    get().select(kind, copy.id);
  },
  move(kind, from, to) {
    const key = { wordStyle: 'wordStyles', plate: 'plates', motion: 'motion' }[kind];
    if (from === to) return;
    get().edit((d) => {
      const [item] = d[key].splice(from, 1);
      d[key].splice(to, 0, item);
    });
  },
  /** Drop a word style on a word: add the word to its keyword list (switching the rule if needed). */
  assignWord(styleId, wordText) {
    const clean = String(wordText).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (!clean) return;
    get().edit((d) => {
      const ws = d.wordStyles.find((w) => w.id === styleId);
      if (!ws) return;
      if (ws.match.target !== 'keywords') ws.match = { ...ws.match, target: 'keywords', words: [] };
      if (!ws.match.words.some((w) => w.toLowerCase() === clean)) ws.match.words.push(clean);
    });
    get().select('wordStyle', styleId);
  },
}));

/** The caption style the designer previews with (the design's base). */
export const previewStyle = (design) => designStyle(design);
