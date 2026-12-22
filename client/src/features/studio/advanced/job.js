/*
 * Long work that both the user and an AI assistant can start (tracking, content-aware fill, captions).
 * `job` is null for the user. For an assistant it is { path, time, points, onProgress }: then problems
 * are thrown and what was made is returned, instead of messages on the screen.
 */
import { useStudio } from '../store';
import { runTask } from '../actions';

const S = useStudio.getState;

/** A problem: told to the assistant that asked, or to the user. */
export function fail(job, message) {
  if (job) throw new Error(message);
  S().notify(message, 'error');
}
/** The end of a job: what was made, for the assistant, or a message for the user. */
export function done(job, message, made = {}) {
  if (job) return { ...made, result: message };
  if (made.select?.length) S().select(made.select);
  S().notify(message);
}
/** A task with its bar in the editor; an assistant's one also reports how far it is, and its errors. */
export const work = (label, job, fn, extra = {}) => runTask(label, (progress, signal) => fn((p, l) => {
  progress(p, l);
  job?.onProgress?.(p, l);
}, signal), { ...extra, rethrow: !!job });
