// Lune, Cueito's language model (https://cueito.com/docs): "Lune Lite" in the app. It reads text only
// (no pictures), about 32,000 tokens at a time, and takes the shape of OpenAI's chat calls. Here it
// looks like generate() of gemini.js from outside, so the Assistant can use either.
import { cueitoKey, cueitoUrl } from '../cueito.js';
import { getAiEditor } from '../settings.js';
import { AiBusy } from './gemini.js';
import { addSpend, costOf, tokensOf } from './spend.js';

export const LUNE = 'lune';
export const hasLune = () => !!cueitoKey();

const AT_ONCE = 2; // Cueito's limit for one key
const PATIENCE = 25_000; // ms in line or told to wait; after that another model does it
const TIMEOUT = 45_000;
const REST = 60_000;
let restUntil = 0; // it did not answer: not asked again before this
export const wakeLune = () => (restUntil = 0); // (for tests)

let busy = 0;
const line = [];
async function room() {
  if (busy >= AT_ONCE) {
    await new Promise((resolve, reject) => {
      const turn = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => { line.splice(line.indexOf(turn), 1); reject(new AiBusy()); }, PATIENCE);
      line.push(turn);
    });
  } else busy++;
}
const leave = () => { const next = line.shift(); if (next) next(); else busy--; };

const textOf = (r) => (typeof r === 'string' ? r : (r || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n'));
/** Steps as gemini.js has them -> chat messages. */
export function messagesOf(system, input) {
  const list = [{ role: 'system', content: system }];
  for (const x of input) {
    if (x.type === 'user_input') list.push({ role: 'user', content: textOf(x.content) });
    else if (x.type === 'model_output') list.push({ role: 'assistant', content: textOf(x.content) });
    else if (x.type === 'function_call') {
      if (list.at(-1).role !== 'assistant') list.push({ role: 'assistant', content: null });
      (list.at(-1).tool_calls ??= []).push({ id: x.id, type: 'function', function: { name: x.name, arguments: JSON.stringify(x.arguments || {}) } });
    } else if (x.type === 'function_result') list.push({ role: 'tool', tool_call_id: x.call_id, content: textOf(x.result) });
  }
  return list;
}

/**
 * { text, calls, steps, cost, model }, like generate(). Throws AiBusy when it is not there.
 * schema: the answer comes back as `json` in that shape. Lune fills in a form best as the arguments of
 * a function it has to call.
 */
export async function askLune({ system, input: asked, tools, schema, job, maxTokens = 1500, timeout = TIMEOUT }) {
  const input = typeof asked === 'string' || asked[0]?.type === 'text' ? [{ type: 'user_input', content: asked }] : asked;
  if (schema) tools = [{ name: 'answer', description: 'Give the finished answer. Fill in every field.', parameters: schema }];
  if (!hasLune() || restUntil > Date.now()) throw new AiBusy();
  await room();
  let data;
  try {
    const body = JSON.stringify({
      model: LUNE, messages: messagesOf(system, input), max_tokens: maxTokens, temperature: 0.1,
      ...(tools ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {}),
      ...(schema ? { tool_choice: { type: 'function', function: { name: 'answer' } } } : {}),
    });
    for (let i = 1; ; i++) {
      const res = await fetch(`${cueitoUrl()}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${cueitoKey()}`, 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(timeout) });
      if (res.ok) { data = await res.json(); break; }
      const why = (await res.text().catch(() => '')).slice(0, 300), wait = (Number(res.headers.get('retry-after')) || 2) * 1000;
      if (i < 3 && [429, 502, 503].includes(res.status) && wait <= 6000) { await new Promise((r) => setTimeout(r, wait)); continue; }
      console.error(`lune: answered ${res.status}: ${why}`);
      if (![400, 413, 429].includes(res.status)) restUntil = Date.now() + REST;
      throw new AiBusy();
    }
  } catch (err) {
    if (err instanceof AiBusy) throw err;
    console.error('lune:', err.message);
    restUntil = Date.now() + REST;
    throw new AiBusy();
  } finally {
    leave();
  }
  const read = data.usage?.prompt_tokens || 0;
  const usage = { total_input_tokens: read, total_output_tokens: Math.max(data.usage?.completion_tokens || 0, (data.usage?.total_tokens || 0) - read) };
  const cost = costOf(LUNE, usage, await getAiEditor());
  await addSpend(cost, job, tokensOf(usage)).catch((err) => console.warn('lune: cost not saved', err.message));
  const said = data.choices?.[0]?.message || {}, text = said.content || '', steps = text ? [{ type: 'model_output', content: [{ type: 'text', text }] }] : [];
  const calls = (said.tool_calls || []).map((c, i) => {
    let args = {}, broken = false;
    try { args = JSON.parse(c.function.arguments || '{}'); } catch { broken = true; }
    return { id: c.id || `call_${Date.now()}_${i}`, name: c.function.name, args: args && typeof args === 'object' ? args : {}, broken };
  });
  if (schema) {
    const [a] = calls;
    if (!a || a.broken || !Object.keys(a.args).length) {
      console.error(`lune: the form came back ${a ? 'broken' : 'empty'} (${data.choices?.[0]?.finish_reason}), ${text.length} characters`);
      throw new AiBusy();
    }
    return { text, json: a.args, calls: [], steps, cost, model: LUNE, usage };
  }
  for (const c of calls) steps.push({ type: 'function_call', id: c.id, name: c.name, arguments: c.args });
  return { text, calls, steps, cost, model: LUNE, usage };
}

/** Does the key work for it? For the admin page. */
export async function checkLune() {
  const model = LUNE;
  if (!hasLune()) return { model, ok: false, error: 'CUEITO_API_KEY is not set in server/.env' };
  try {
    const res = await fetch(`${cueitoUrl()}/models/${LUNE}`, { headers: { Authorization: `Bearer ${cueitoKey()}` }, signal: AbortSignal.timeout(8000) });
    if (res.ok) return { model, ok: true, name: 'Lune' };
    return { model, ok: false, error: res.status === 401 || res.status === 403 ? 'The key was refused' : `Cueito answered ${res.status}` };
  } catch (err) {
    return { model, ok: false, error: err.message };
  }
}
