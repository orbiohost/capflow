/*
 * The AI assistant working in this project (through the MCP connector), as the editor shows it:
 * its name, what it is doing, what it did, whether the user paused it, and what "Undo AI changes"
 * takes back. Outside the project document, so nothing here is saved or undone.
 */
import { create } from 'zustand';
import { mergeDocs } from '@framity/shared/studio/merge';
import { useStudio } from '../store';

const LOG_MAX = 60;
const COLORS = { claude: '#d97757', chatgpt: '#10a37f' };
const OTHER = ['#8b7cf6', '#e0568b', '#3d9bff', '#e0a13a'];

export function agentColor(name = '') {
  const known = Object.keys(COLORS).find((k) => name.toLowerCase().startsWith(k));
  if (known) return COLORS[known];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return OTHER[h % OTHER.length];
}

const EMPTY = {
  projectId: null,
  name: null, // "Claude"; null = no assistant has been here
  color: OTHER[0],
  label: null, // what it is doing now
  calls: [], // ids of the calls still running
  lastAt: 0,
  waiting: false, // an edit waits until the user lets go of the mouse
  log: [], // [{ id, label, at, state: 'done' | 'failed', write, targets }], newest first
  moves: [], // where the cursor goes next: [{ id, tool, label, targets, time, write, phase }]
  paused: false,
  // "Undo AI changes": the project as it would be with only the user's own edits, and the project
  // as the assistant's last edit left it (what the user changed since then is kept)
  without: null,
  after: null,
  edits: 0,
};

let seq = 0;

/** The project with the user's edits up to `now` but none of the assistant's. */
function userOnly({ without, after }, now) {
  if (!without) return now;
  if (now === after) return without;
  // what the user changed since the assistant's last edit, put on top of the version without it
  return { ...mergeDocs(after, now, without), thumb: now.thumb };
}

export const useAgent = create((set, get) => ({
  ...EMPTY,
  follow: true, // the playhead goes to what the assistant changes while the user is idle
  setFollow: (follow) => set({ follow }),

  reset: (projectId) => set({ ...EMPTY, projectId }),
  setPaused: (paused) => set({ paused }),
  setWaiting: (waiting) => {
    if (get().waiting !== waiting) set({ waiting });
  },

  /** An 'agent' event from the server (see server/api/src/lib/mcp/presence.js). */
  event: (e) => set((s) => {
    const name = e.name || s.name || 'AI assistant';
    const base = { name, color: agentColor(name), lastAt: Date.now() };
    const move = (x, phase) => ({ id: ++seq, tool: x.tool, label: x.label, targets: x.targets || [], time: x.time, write: !!e.write, phase });
    if (e.phase === 'start') {
      return { ...base, label: e.label, calls: [...s.calls.filter((c) => c !== e.call), e.call], moves: [...s.moves, move(e, 'start')].slice(-40) };
    }
    const calls = s.calls.filter((c) => c !== e.call);
    const steps = e.phase === 'done' ? (e.steps?.length ? e.steps : [e]) : [];
    const log = (e.phase === 'done' ? steps : [e])
      .map((x) => ({ id: ++seq, label: x.label, at: Date.now(), state: e.phase, write: !!e.write, targets: x.targets || [] }))
      .reverse();
    return {
      ...base,
      calls,
      label: calls.length ? s.label : null,
      log: [...log, ...s.log].slice(0, LOG_MAX),
      moves: [...s.moves, ...steps.map((x) => move(x, 'done'))].slice(-40),
    };
  }),
  nextMove: () => {
    // "about to" moves only matter while nothing newer has happened
    const list = get().moves;
    const i = list.findIndex((m, n) => m.phase !== 'start' || n === list.length - 1);
    if (i < 0) return null;
    set({ moves: list.slice(i + 1) });
    return list[i];
  },

  /** Called with every assistant edit: `mine` is the project just before it, `after` just after. */
  remember: (mine, after) => set((s) => ({ without: userOnly(s, mine), after, edits: s.edits + 1 })),

  /** Take the assistant's changes out and keep the user's own. One undo step. */
  undoAll: () => {
    const s = get();
    const studio = useStudio.getState();
    if (!s.without || studio.doc?.id !== s.without.id) return false;
    studio.flushEdits();
    studio.restore(userOnly(s, useStudio.getState().doc));
    set({ without: null, after: null, edits: 0 });
    return true;
  },
  keepAll: () => set({ without: null, after: null, edits: 0 }),
}));
