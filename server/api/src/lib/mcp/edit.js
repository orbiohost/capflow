// Load, change, save: how every MCP tool changes a project.
import { HttpError } from '../errors.js';
import { loadProject, openEditors, saveProject } from '../studioProjects.js';
import { beforeAssistantEdit } from '../checkpoints.js';
import { projectId } from './helpers.js';

// Assistants send several edits at once. Those of one project wait for each other, else they all start
// from the same version and all but one have to start over, or give up.
const editing = new Map(); // "user:project" -> the last edit in line
async function inTurn(key, work) {
  const turn = (editing.get(key) || Promise.resolve()).then(work, work);
  editing.set(key, turn);
  try {
    return await turn;
  } finally {
    if (editing.get(key) === turn) editing.delete(key);
  }
}

/**
 * `fn(doc)` mutates the document and returns what to tell the assistant. A save racing another one
 * (the editor saving at the same moment, a second file arriving) is retried on the new version.
 */
export async function edit(user, args, fn, options) {
  const id = projectId(args);
  return inTurn(`${user.id}:${id}`, () => change(user, id, args, fn, options));
}

async function change(user, id, args, fn, { attempts = 3 } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const { project, doc } = await loadProject(user.id, id);
    if (!doc) throw new HttpError(500, 'This project could not be read');
    // the assistant may say which version it looked at: then a change made since is not overwritten
    if (args.base_version != null && Number(args.base_version) !== project.version) {
      throw new HttpError(409, `The project changed since version ${args.base_version} (now ${project.version}). Call get_project again before editing.`);
    }
    const result = fn(doc);
    // nothing to change: no new version, and nothing for open editors to reload
    if (result?.unchanged) return { ...result, project_id: id, version: project.version };
    // a way back, before the first edit of this round; editing goes on if it can't be made
    if (attempt === 1) await beforeAssistantEdit(project).catch((err) => console.warn('mcp: no checkpoint made', id, err.message));
    doc.updatedAt = Date.now();
    try {
      const saved = await saveProject(user.id, id, doc, { baseVersion: project.version, source: 'mcp' });
      return { ...(result || {}), project_id: id, version: saved.version, live: openEditors(user.id, id) > 0 };
    } catch (err) {
      if (err.status !== 409 || attempt === attempts) throw err;
    }
  }
  return null;
}
