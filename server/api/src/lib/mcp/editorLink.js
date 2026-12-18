// The link between an AI assistant (MCP) and the editors that have its project open. Everything
// goes to the editor over the project's change feed (studioProjects.js) and, where an answer is
// needed, comes back with POST /api/studio/projects/:id/agent/replies/:requestId.
//
//   ask()           wants something only the editor can do: draw frames, say where the playhead is.
//                   With no editor open (or a tab that sleeps), one opens on the server (hidden.js)
//   syncEditors()   the user's latest edits are saved to the account before the assistant reads or
//                   edits, so it never works on an old copy
//   announce()      shows the assistant in the editor (its cursor and what it is doing)
//   pause           the user's "Pause AI" button: edits are refused until they press Resume
//
// Kept in memory, like the feed: the API runs as one instance.
import crypto from 'crypto';
import { HttpError } from '../errors.js';
import { emitProjectEvent, hiddenEditors, onHiddenGone, openEditors } from '../studioProjects.js';
import { hasRenderer, openHidden } from './hidden.js';

const key = (userId, projectId) => `${userId}:${projectId}`;
const requests = new Map(); // requestId -> { key, take(answer) }
const silentUntil = new Map(); // project -> time: its editors don't answer (an old tab), don't wait for them
const paused = new Set();

/**
 * Ask the open editors. all: false resolves with the first good answer; all: true waits for every
 * editor, but no longer than `grace` ms after the first one. Resolves to the list of answers
 * (empty when nobody answered in time). hidden: ask the editor on the server, not the user's.
 */
function request(userId, projectId, kind, payload, { timeout, all = false, grace = 700, hidden = false }) {
  const editors = (hidden ? hiddenEditors : openEditors)(userId, projectId);
  if (!editors) return Promise.resolve([]);
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const answers = [];
    let got = 0;
    let graceTimer;
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(graceTimer);
      stopWatching?.();
      requests.delete(id);
      resolve(answers);
    };
    const timer = setTimeout(finish, timeout);
    const stopWatching = hidden ? onHiddenGone(userId, projectId, finish) : null; // it stopped: nobody will answer
    requests.set(id, {
      key: key(userId, projectId),
      claimed: false,
      take(answer) {
        got++;
        // an editor that failed still counts, but a good answer goes first
        if (answer?.error) answers.push(answer);
        else answers.unshift(answer);
        if (got >= editors || this.claimed || (!all && !answer?.error)) return finish();
        if (all) graceTimer ??= setTimeout(finish, grace);
      },
    });
    emitProjectEvent(userId, projectId, { type: 'request', id, kind, ...payload, ...(hidden ? { hidden } : {}) });
  });
}

/** An editor's answer. False when the request is unknown or already done. */
export function answerRequest(userId, projectId, requestId, answer) {
  const r = requests.get(requestId);
  if (!r || r.key !== key(userId, projectId)) return false;
  // work that one editor does for all of them: the first to ask gets it
  if (answer?.claim) return r.claimed ? false : (r.claimed = true);
  r.take(answer);
  return true;
}

/** Something only an open editor can do. Throws with words for the assistant when it can't. */
export async function ask(userId, projectId, kind, payload = {}, timeout = 25_000) {
  const open = openEditors(userId, projectId) > 0;
  const onServer = hasRenderer() && kind !== 'state'; // where the user is, only their own editor knows
  if (!open && !onServer) {
    throw new HttpError(409, `This needs the project open in the editor (it runs on the user's device). Ask the user to open /studio/${projectId} and try again.`);
  }
  // a tab in the background may be asleep: find out before giving it the work
  const awake = open && (!onServer || (await request(userId, projectId, 'state', {}, { timeout: 4000 })).length > 0);
  let answer;
  if (awake) {
    [answer] = await request(userId, projectId, kind, payload, { timeout });
    if (!answer) throw new HttpError(504, 'The editor is open but did not answer in time. Its tab may be asleep: ask the user to bring it to the front, then try again.');
  } else {
    const release = await openHidden(userId, projectId, timeout);
    try {
      [answer] = await request(userId, projectId, kind, payload, { timeout, hidden: true });
    } finally {
      release();
    }
    if (!answer) throw new HttpError(504, `This took too long on Framity's server, or needed more memory than it has. Ask for less at once, or ask the user to open /studio/${projectId}.`);
  }
  if (answer.error) throw new HttpError(422, `The editor could not do this: ${String(answer.error).slice(0, 300)}`);
  return answer;
}

/** Get the user's unsaved and unsynced edits into the account first. Never fails, never waits long. */
export async function syncEditors(userId, projectId) {
  const k = key(userId, projectId);
  if (!openEditors(userId, projectId) || (silentUntil.get(k) || 0) > Date.now()) return;
  const answers = await request(userId, projectId, 'sync', {}, { timeout: 5000, all: true });
  if (answers.length) silentUntil.delete(k);
  else {
    if (silentUntil.size > 5000) silentUntil.clear();
    silentUntil.set(k, Date.now() + 60_000);
  }
}

export function announce(userId, projectId, event) {
  emitProjectEvent(userId, projectId, { type: 'agent', ...event });
}

export const isPaused = (userId, projectId) => paused.has(key(userId, projectId));
export function setPaused(userId, projectId, on) {
  if (on) paused.add(key(userId, projectId));
  else paused.delete(key(userId, projectId));
  emitProjectEvent(userId, projectId, { type: 'agent-paused', paused: !!on });
}
