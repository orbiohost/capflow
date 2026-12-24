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
let byPerson = false;

/** Bring the assistant's saved edits (person: somebody else's) into the open project, keeping what the user is doing. */
export function takeEdits(id, person = false) {
  byPerson = person;
  if (taking) {
    again = true; // one more arrived meanwhile: look once more when this is done
    return taking;
  }
  taking = (async () => {
    try {
      do {
        again = false;
        const before = A().edits, human = byPerson;
        await takeAssistantEdit(id, { ready: () => handsOff(30_000), person: human, onApply: human ? undefined : (mine, after) => A().remember(mine, after) });
        if (!human && !before && A().edits) S().notify(`${A().name || 'Your AI assistant'} is editing this project. You can undo its changes.`);
      } while (again);
      finishMedia();
    } catch (e) {
      console.warn("[studio] could not take the change", e);
    } finally {
      taking = null;
    }
  })();
  return taking;
}

// ---- requests ------------------------------------------------------------------------------------
// heavy work, or work that must happen once: only one of the open editors does it
const ONE_EDITOR = new Set(['script', 'review', 'silences', 'preview', 'text', 'audioKeys', 'zoom', 'work', 'sound']);

/** The project as the assistant last saw it, with its last edit in it. */
async function current(id, e) {
  if ((e.version || 0) > syncedVersion(id)) await takeEdits(id);
  S().flushEdits();
  if (S().doc?.id !== id) throw new Error('The project was closed');
  return S().doc;
}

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
    const doc = await current(id, e);
    const { captureFrames } = await import('./capture');
    return captureFrames(doc, { times: Array.isArray(e.times) && e.times.length ? e.times : [S().time], size: e.size, labels: e.labels });
  },
  review: async (id, e) => {
    const doc = await current(id, e);
    const { review } = await import('./review');
    return review(doc, e);
  },
  // a Custom Shader's WGSL compiled on this editor's GPU: the errors, on the source's own lines
  compileShader: async (id, e) => {
    const { compileShader } = await import('../engine/gpu/customShader');
    const r = await compileShader(String(e.source || ''));
    return { ok: r.ok, gpu: r.gpu, note: r.note, errors: r.errors.slice(0, 30), params: r.params.map(({ name, type, slot, min, max, def }) => ({ name, type, slot, min, max, def })) };
  },
  silences: async (id, e) => {
    const doc = await current(id, e);
    const { silentRanges, speechClips } = await import('../engine/silence');
    const clips = e.clips?.length ? doc.clips.filter((c) => e.clips.includes(c.id)) : speechClips(doc);
    return { ranges: await silentRanges(clips, { db: e.db, min: e.min, pad: e.pad }), clips: clips.length };
  },
  preview: async (id, e) => {
    const doc = await current(id, e);
    const { makePreview } = await import('./preview');
    return makePreview(id, doc, e);
  },
  script: async (id, e) => {
    await current(id, e);
    const { runAssistantScript } = await import('./script');
    const out = await runAssistantScript(e.code, { id, ready: () => handsOff(5000) });
    return { ...out, ...(await saveNow(id, !out.failed)) };
  },
  // Convert Audio to Keyframes: only a browser can decode the sound
  audioKeys: async (id, e) => {
    const doc = await current(id, e);
    const path = e.comp_id ? [e.comp_id] : [];
    const [{ commitComp, compAt }, { audioToKeyframes, levelsOf }, { audibleClips, renderMix }] = await Promise.all([import('../advanced/comp'), import('../advanced/assistants'), import('../engine/audio')]);
    const comp = compAt(doc, path);
    const view = comp.root ? doc : { ...doc, tracks: comp.tracks, clips: comp.clips };
    if (!audibleClips(view).length) throw new Error('Nothing can be heard here: no sound, or it is muted');
    const levels = levelsOf(await renderMix(view, 0, comp.duration), doc.settings.fps || 30);
    if (!levels.both.some(([, v]) => v > 1e-5)) throw new Error('It is silent from start to end');
    await handsOff(5000);
    if (S().doc?.id !== id) throw new Error('The project was closed');
    const made = commitComp(path, (cd) => audioToKeyframes(cd, levels, comp.duration));
    const layer = compAt(S().doc, path).clips.find((c) => c.id === made);
    return { id: made, name: layer.name, controls: layer.controls.map((c) => c.name), ...(await saveNow(id, true)) };
  },
  // sound effects, music and sound from code: made here, sent to the server, which puts them in the project
  sound: async (id, e) => {
    const { makeSounds } = await import('./sound');
    return makeSounds(id, e.sounds);
  },
  // zooms where something happens in a recording: found in its frames
  zoom: async (id, e) => {
    await current(id, e);
    const { autoZoom } = await import('../saas');
    const zooms = await autoZoom(e.clip_id, e.opts || {}, { path: e.comp_id ? [e.comp_id] : [] });
    return { zooms, ...(await saveNow(id, zooms > 0)) };
  },
  // tracking, captions and other work that can take minutes: see work.js
  work: async (id, e) => {
    await current(id, e);
    await handsOff(5000);
    const { startWork } = await import('./work');
    return startWork(e, () => saveNow(id, S().doc?.id === id));
  },
  // every open editor is asked: the one that does the work knows it
  workStatus: async (id, e) => {
    const { checkWork } = await import('./work');
    return checkWork(e);
  },
  // text work that needs the fonts as the browser draws them: explode, shapes or masks from text
  text: async (id, e) => {
    await current(id, e);
    await handsOff(5000);
    const path = e.comp_id ? [e.comp_id] : [];
    const opts = { agent: true, path, time: Number.isFinite(e.time) ? e.time : undefined };
    let ids;
    if (e.op === 'explode') {
      const { explodeText } = await import('../advanced/ExplodeText');
      ids = explodeText(e.clip_id, { ...opts, unit: e.unit, keep: e.keep !== false, parent: !!e.parent, stagger: Math.max(0, Math.min(120, Math.round(e.stagger || 0))) });
    } else if (e.op === 'shapes') {
      const { textToShapes } = await import('../advanced/textToOutlines');
      ids = await textToShapes(e.clip_id, { ...opts, perChar: !!e.per_char });
    } else if (e.op === 'masks') {
      const { textToMasks } = await import('../advanced/textToOutlines');
      const lid = await textToMasks(e.clip_id, opts);
      ids = lid ? [lid] : [];
    } else throw new Error(`Unknown text operation ${e.op}`);
    if (!ids?.length) throw new Error('Nothing was made');
    return { ids, ...(await saveNow(id, true)) };
  },
};

/** Save what the assistant's request changed to the account; somebody saving at the same moment is taken in first. */
async function saveNow(id, ok) {
  for (let i = 0; i < 3 && ok && hasUnsynced(); i++) {
    if (i) await takeEdits(id);
    await syncCurrent({ auto: true });
  }
  return { version: syncedVersion(id), unsaved: hasUnsynced() };
}

const agentUrl = (id, rest) => `/api/studio/projects/${encodeURIComponent(id)}/agent/${rest}`;

async function answer(id, e) {
  if (!ANSWERS[e.kind] || S().doc?.id !== id) return;
  const url = agentUrl(id, `replies/${encodeURIComponent(e.id)}`);
  if (ONE_EDITOR.has(e.kind)) {
    // a tab in front goes first: browsers slow down the ones behind
    if (document.hidden) await new Promise((r) => setTimeout(r, 400));
    const mine = await api(url, { method: 'POST', body: { claim: true } }).catch(() => null);
    if (!mine?.ok) return;
  }
  let body;
  try {
    body = await ANSWERS[e.kind](id, e);
  } catch (err) {
    console.warn(`[studio] the assistant's request "${e.kind}" failed`, err);
    body = { error: err?.message || 'failed' };
  }
  await api(url, { method: 'POST', body }).catch(() => {});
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
