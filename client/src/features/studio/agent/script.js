/*
 * A script an AI assistant wrote (MCP run_script). It runs in the same sandbox as the user's own
 * scripts, without any network, on a private copy of the project: when it is done the changes go into
 * the open project as one undo step, next to what the user did meanwhile; when it fails, none do.
 */
import { mergeDocs, same } from '@framity/shared/studio/merge';
import { useStudio } from '../store';
import { privateCopy, runScript } from '../advanced/scripting';
import { useAgent } from './agentStore';

const S = useStudio.getState;
const LIMIT_MS = 18_000;
const MAX_CLIPS = 3000;
const MAX_LOG = 60;

function check(doc) {
  if (doc.clips.length > MAX_CLIPS) throw new Error(`The script made ${doc.clips.length} layers; at most ${MAX_CLIPS} fit in a project`);
  for (const c of doc.clips) {
    if (!Number.isFinite(c.start) || !Number.isFinite(c.duration) || c.duration <= 0) throw new Error(`Layer "${c.name || c.id}" got a start or duration that is not a number`);
  }
}

export async function runAssistantScript(code, { ready, id }) {
  S().flushEdits();
  const base = S().doc;
  const host = privateCopy(base, S().time);
  const logs = [];
  const log = (level, text) => logs.length < MAX_LOG && logs.push(`${level === 'log' ? '' : `${level}: `}${String(text).slice(0, 500)}`);
  const end = await new Promise((resolve) => {
    runScript(code, { log, done: (text) => resolve({ text }), fail: (text, line) => resolve({ failed: String(text).slice(0, 600), line }) }, { host, limit: LIMIT_MS });
  });
  if (end.failed) return { failed: end.failed, line: end.line, logs };
  const made = JSON.parse(JSON.stringify(host.doc)); // what will be saved: no undefined, no NaN
  try {
    check(made);
  } catch (e) {
    return { failed: e.message, logs };
  }
  const result = { returned: end.text ? String(end.text).slice(0, 4000) : undefined, logs };
  const was = new Map(base.clips.map((c) => [c.id, c]));
  const now = new Set(made.clips.map((c) => c.id));
  const added = made.clips.filter((c) => !was.has(c.id)).map((c) => c.id);
  const changed = made.clips.filter((c) => was.has(c.id) && !same(was.get(c.id), c)).map((c) => c.id);
  const removed = base.clips.filter((c) => !now.has(c.id)).map((c) => c.id);
  if (!added.length && !changed.length && !removed.length && same(base.tracks, made.tracks)) return { ...result, nothing_changed: true };

  await ready();
  S().flushEdits();
  const mine = S().doc;
  if (mine?.id !== id) throw new Error('The project was closed');
  const merged = { ...(mine === base ? made : mergeDocs(base, mine, made)), thumb: mine.thumb };
  useAgent.getState().remember(mine, merged);
  S().restore(merged);
  return { ...result, added: added.slice(0, 200), changed: changed.slice(0, 200), removed: removed.slice(0, 200) };
}
