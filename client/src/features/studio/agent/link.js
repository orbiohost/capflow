/*
 * This editor's side of the AI connector (server/api/src/lib/mcp/editorLink.js). Events arrive on
 * the project's live feed: the assistant's activity, its saved edits, and requests that only an
 * open editor can answer (pictures of the canvas, the playhead, "save the user's work first").
 */
import { api } from '@/lib/api';
import { finishMedia } from '../actions';
import { useStudio } from '../store';
import { hasUnsynced, syncCurrent, syncedVersion, takeAssistantEdit } from '../sync';
import { useAgent } from './agentStore';

const S = useStudio.getState;
const A = useAgent.getState;

// ---- is the user busy? --------------------------------------------------------------------------
let pointerDown = false;
let lastInput = 0;
if (typeof window !== 'undefined') {
  const input = (down) => () => {
    lastInput = Date.now();
    if (down !== undefined) pointerDown = down;
  };
  window.addEventListener('pointerdown', input(true), true);
  for (const up of ['pointerup', 'pointercancel', 'dragend']) window.addEventListener(up, input(false), true);
  window.addEventListener('blur', () => (pointerDown = false));
  window.addEventListener('keydown', input(), true);
  window.addEventListener('wheel', input(), { capture: true, passive: true });
}
/** Milliseconds since the user last did something. */
export const idleFor = () => (pointerDown ? 0 : Date.now() - lastInput);

/** Resolves when the user lets go of what they are dragging (or after `max` ms). */
async function handsOff(max) {
  const until = Date.now() + max;
  while (pointerDown && Date.now() < until) {
    A().setWaiting(true);
    await new Promise((r) => setTimeout(r, 60));
  }
  A().setWaiting(false);
}

// ---- the assistant's edits -----------------------------------------------------------------------
let taking = null;
let again = false;

/** Bring the assistant's saved edits into the open project, keeping what the user is doing. */
export function takeEdits(id) {
  if (taking) {
    again = true; // one more arrived meanwhile: look once more when this is done
    return taking;
  }
  taking = (async () => {
    try {
      do {
        again = false;
        const before = A().edits;
        await takeAssistantEdit(id, { ready: () => handsOff(30_000), onApply: (mine, after) => A().remember(mine, after) });
        if (!before && A().edits) S().notify(`${A().name || 'Your AI assistant'} is editing this project. You can undo its changes.`);
      } while (again);
      finishMedia();
    } catch (e) {
      console.warn("[studio] could not take the assistant's change", e);
    } finally {
      taking = null;
    }
  })();
  return taking;
}

// ---- requests ------------------------------------------------------------------------------------
const ANSWERS = {
  state: () => {
    const s = S();
    return { state: { time: s.time, playing: s.playing, selection: s.selection, mode: s.prefs.editorMode } };
  },
  sync: async () => {
    await handsOff(3000);
    if (hasUnsynced()) await syncCurrent({ auto: true });
    return { ok: true };
  },
  frames: async (id, e) => {
    // the assistant's last edit may still be on its way here: the picture must show it
    if ((e.version || 0) > syncedVersion(id)) await takeEdits(id);
    S().flushEdits();
    const { captureFrames } = await import('./capture');
    const s = S();
    if (s.doc?.id !== id) throw new Error('The project was closed');
    return captureFrames(s.doc, { times: Array.isArray(e.times) && e.times.length ? e.times : [s.time], size: e.size, labels: e.labels });
  },
};

const agentUrl = (id, rest) => `/api/studio/projects/${encodeURIComponent(id)}/agent/${rest}`;

async function answer(id, e) {
  if (!ANSWERS[e.kind] || S().doc?.id !== id) return;
  let body;
  try {
    body = await ANSWERS[e.kind](id, e);
  } catch (err) {
    console.warn(`[studio] the assistant's request "${e.kind}" failed`, err);
    body = { error: err?.message || 'failed' };
  }
  await api(agentUrl(id, `replies/${encodeURIComponent(e.id)}`), { method: 'POST', body }).catch(() => {});
}

// ---- pause ---------------------------------------------------------------------------------------
export async function pauseAgent(paused) {
  const id = S().doc?.id;
  if (!id) return;
  const was = A().paused;
  A().setPaused(paused);
  try {
    await api(agentUrl(id, 'pause'), { method: 'POST', body: { paused } });
  } catch (e) {
    A().setPaused(was);
    S().notify(`Could not ${paused ? 'pause' : 'resume'} the assistant: ${e.message}`, 'error');
  }
}

/** Listen to a project's feed. `es` is its EventSource. */
export function listenToAgent(es, id) {
  if (A().projectId !== id) A().reset(id);
  const on = (type, fn) => es.addEventListener(type, (ev) => {
    let e = null;
    try {
      e = JSON.parse(ev.data);
    } catch {}
    if (e) fn(e);
  });
  let first = true;
  es.addEventListener('open', () => (first = true));
  on('agent-paused', (e) => {
    // the server forgot (it restarted) while this editor still says paused: the user's choice stands
    if (first && A().paused && !e.paused) pauseAgent(true);
    else A().setPaused(!!e.paused);
    first = false;
  });
  on('agent', (e) => A().event(e));
  on('request', (e) => answer(id, e));
}
