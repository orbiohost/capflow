// Google Gemini for the AI Editor: it watches the user's files, writes the plan of a video and answers
// changes typed in the Studio. Google's Interactions API, over plain HTTPS. The key stays here
// (GEMINI_API_KEY in server/.env) and must be on the paid tier: on the free one Google may use the
// content to improve its products, and these are customers' videos.
//
// Nothing is kept at Google: every call says store: false, and files are deleted right after use.
import { Readable } from 'node:stream';
import { HttpError } from '../errors.js';
import { getAiEditor } from '../settings.js';
import { addSpend, costOf, tokensOf } from './spend.js';

const TRIES = 4;
const REVISION = '2026-05-20';
export const AWAY = 'The AI is not available right now. Nothing was charged. Please try again in a few minutes.';

export const geminiKey = () => process.env.GEMINI_API_KEY?.trim() || '';
export const hasGemini = () => !!geminiKey();
const root = () => (process.env.GEMINI_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pauseUnit = 1000;
export const setPauseUnit = (ms) => (pauseUnit = ms); // (tests don't wait)

/** The AI can't be reached or is over its limit: worth trying again later. */
export class AiBusy extends HttpError {
  /** spent: the spending cap at Google is reached, which counts for every model. */
  constructor(message = AWAY, spent = false) {
    super(503, message);
    this.spent = spent;
  }
}

async function send(url, init, { timeout = 120_000, tries = TRIES } = {}) {
  if (!hasGemini()) {
    console.error('gemini: GEMINI_API_KEY is not set in server/.env');
    throw new AiBusy();
  }
  for (let i = 1; ; i++) {
    let res;
    let why;
    try {
      const { headers, ...rest } = init();
      res = await fetch(url, { ...rest, headers: { 'x-goog-api-key': geminiKey(), ...headers }, signal: AbortSignal.timeout(timeout) });
      if (res.ok) return res;
      why = (await res.text().catch(() => '')).slice(0, 600);
    } catch (err) {
      why = err.message;
    }
    // a limit per day or per month (also the spending cap set in AI Studio), or no room for minutes: waiting here is no use
    if (res?.status === 429 && /per day|retry in \d+[hm]|spending cap/i.test(why)) {
      console.error(`gemini: over the limit: ${why.slice(0, 220)}`);
      throw new AiBusy(AWAY, /spending cap/i.test(why));
    }
    const again = !res || [408, 429, 500, 502, 503, 504].includes(res.status);
    if (!again || i >= tries) {
      console.error(`gemini: ${new URL(url).pathname} answered ${res?.status || 'nothing'}: ${why}`);
      if (res && !again && res.status === 400) throw new HttpError(422, 'The AI could not work with this. Try other files, or other words.');
      throw new AiBusy();
    }
    const after = Number(res?.headers.get('retry-after'));
    await sleep((after > 0 ? Math.min(after, 40) : 2 ** i) * pauseUnit);
  }
}

const words = (steps) => steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');

/**
 * One call. input: a text, or parts and steps as Google's docs name them. schema: the answer is JSON
 * of that shape, parsed. tools: functions it may ask for; they come back in `calls`, and `steps` is
 * what to put in front of their results in the next call.
 */
export async function generate(ask) {
  const { watchModel } = await getAiEditor();
  if (ask.model === watchModel || (restUntil.get(ask.model) || 0) <= Date.now()) {
    try {
      return await generateWith(ask.model === watchModel ? ask : { timeout: 75_000, tries: 2, ...ask });
    } catch (err) {
      if (!(err instanceof AiBusy) || err.spent || ask.model === watchModel) throw err;
      // the better model is full (it happens at busy hours): the quick one does this, for a few minutes
      restUntil.set(ask.model, Date.now() + 5 * 60_000);
      console.warn(`gemini: ${ask.model} is not available, ${watchModel} takes over`);
    }
  }
  return generateWith({ ...ask, model: watchModel, timeout: undefined, thinking: ask.thinking === 'low' ? 'medium' : ask.thinking });
}
const restUntil = new Map(); // model -> when to ask it again
export const wakeGemini = () => restUntil.clear(); // (for tests)

async function generateWith({ model, input, system, schema, tools, thinking = 'low', maxTokens = 16_000, job, timeout, tries }) {
  const res = await send(`${root()}/v1beta/interactions`, () => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Api-Revision': REVISION },
    body: JSON.stringify({
      model, input, store: false,
      ...(system ? { system_instruction: system } : {}),
      ...(schema ? { response_format: { type: 'text', mime_type: 'application/json', schema } } : {}),
      ...(tools ? { tools: tools.map((t) => ({ type: 'function', ...t })) } : {}),
      generation_config: { max_output_tokens: maxTokens, thinking_level: thinking },
    }),
  }), { timeout, tries });
  const data = await res.json();
  const cost = costOf(model, data.usage, await getAiEditor());
  await addSpend(cost, job, tokensOf(data.usage)).catch((err) => console.warn('gemini: cost not saved', err.message));
  const steps = data.steps || [];
  const text = words(steps);
  const calls = steps.filter((s) => s.type === 'function_call').map((s) => ({ id: s.id, name: s.name, args: s.arguments || {} }));
  let json;
  if (schema) {
    try {
      json = JSON.parse(text);
    } catch {
      console.error(`gemini: ${model} did not answer with JSON (${data.status}), ${text.length} characters`);
      throw new AiBusy();
    }
  }
  return { text, json, calls, steps, cost, model, usage: data.usage };
}

/** Send a file (a stream of `size` bytes) to Google. Resolves to { name, uri, mime } when it can be used. */
export async function sendFile({ open, size, mime, name = 'file' }) {
  const start = await send(`${root()}/upload/v1beta/files`, () => ({
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': mime, 'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: name } }),
  }));
  const url = start.headers.get('x-goog-upload-url');
  if (!url) throw new AiBusy();
  const stream = await open();
  // (a stream can be read once, so this step is not tried again here: the whole job is)
  const sent = await send(url, () => ({
    method: 'POST',
    headers: { 'Content-Length': String(size), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: stream instanceof Readable ? Readable.toWeb(stream) : stream,
    duplex: 'half',
  }), { timeout: 10 * 60_000, tries: 1 });
  let { file } = await sent.json();
  for (let i = 0; file.state === 'PROCESSING'; i++) {
    if (i > 100) throw new AiBusy();
    await sleep(2 * pauseUnit);
    file = await (await send(`${root()}/v1beta/${file.name}`, () => ({}))).json();
  }
  if (file.state === 'FAILED') throw new HttpError(422, `The AI could not open "${name}". Try the file in another format.`);
  return { name: file.name, uri: file.uri, mime: file.mimeType || mime };
}

/** Take files off Google again. Never fails: they go by themselves after 48 hours. */
export async function dropFiles(files) {
  await Promise.allSettled(files.filter(Boolean).map((f) => send(`${root()}/v1beta/${f.name}`, () => ({ method: 'DELETE' }), { tries: 2, timeout: 20_000 })));
}

/** Does the key work, and does it know this model? For the admin page. */
export async function checkModel(model) {
  if (!hasGemini()) return { model, ok: false, error: 'GEMINI_API_KEY is not set in server/.env' };
  try {
    const res = await fetch(`${root()}/v1beta/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': geminiKey() }, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { model, ok: true, name: (await res.json()).displayName || model };
    return { model, ok: false, error: res.status === 404 ? 'There is no such model' : res.status === 400 || res.status === 403 ? 'The key was refused' : `Google answered ${res.status}` };
  } catch (err) {
    return { model, ok: false, error: err.message };
  }
}
