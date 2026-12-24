/*
 * Sound calculated by code (the Sound panel's Code page, and generate_sound of an AI assistant). The
 * code may come from anywhere, so it runs like a script does (advanced/scripting.js): in a worker,
 * inside a sandboxed iframe, without internet, and it is stopped when it takes too long.
 */
import { KIT_SOURCE, MAX_CODE_SOUND, MAX_SOUND_CODE, SOUND_RATE } from '@framity/shared/studio/soundKit';
import { NO_NETWORK, frameHtml } from '../advanced/scripting';

const LIMIT = 20_000;

const WORKER = `${KIT_SOURCE}
const console = { log() {}, info() {}, warn() {}, error() {} };
onmessage = async (e) => {
  const m = e.data;
  if (m.type !== 'run') return;
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const kit = makeKit(${SOUND_RATE}, m.duration, m.seed);
    await new AsyncFunction('kit', 'console', m.code)(kit, console);
    postMessage({ type: 'sound', left: kit.left, right: kit.right });
  } catch (err) {
    const line = /<anonymous>:(\\d+)/.exec(err && err.stack || '');
    postMessage({ type: 'fail', text: String(err && err.message || err), line: line ? Number(line[1]) - 2 : null });
  }
};`;

const channel = (x, length) => {
  if (!(x instanceof Float32Array) || x.length !== length) throw new Error('kit.left and kit.right must keep their length: write into them, or use kit.add');
  for (let i = 0; i < length; i++) if (!Number.isFinite(x[i])) throw new Error('The sound has samples that are not numbers (NaN). Look for a division by zero');
  return x;
};

/** Run it. Resolves to an AudioBuffer; rejects with words for the person or the assistant who wrote it. */
export function codeSound(code, { duration, seed = 1 } = {}) {
  if (typeof code !== 'string' || !code.trim()) return Promise.reject(new Error('There is no code to run'));
  if (code.length > MAX_SOUND_CODE) return Promise.reject(new Error(`The code is over ${MAX_SOUND_CODE} characters`));
  if (!(duration >= 0.05 && duration <= MAX_CODE_SOUND)) return Promise.reject(new Error(`The length must be 0.05 to ${MAX_CODE_SOUND} seconds`));
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.display = 'none';
    frame.srcdoc = frameHtml(NO_NETWORK, WORKER);
    const end = (err, value) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      frame.remove(); // this also ends the worker, even in an endless loop
      if (err) reject(err);
      else resolve(value);
    };
    const onMessage = (e) => {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return;
      const m = e.data;
      if (m.type === 'ready') frame.contentWindow.postMessage({ type: 'run', code, duration, seed }, '*');
      else if (m.type === 'fail') end(new Error(`${String(m.text).slice(0, 400)}${m.line > 0 ? ` (line ${Number(m.line)})` : ''}`));
      else if (m.type === 'sound') {
        try {
          const length = Math.ceil(SOUND_RATE * duration);
          const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: SOUND_RATE });
          buffer.copyToChannel(channel(m.left, length), 0);
          buffer.copyToChannel(channel(m.right, length), 1);
          end(null, buffer);
        } catch (err) {
          end(err);
        }
      }
    };
    const timer = setTimeout(() => end(new Error(`The code was stopped after ${LIMIT / 1000} seconds: calculate less, or look for an endless loop`)), LIMIT);
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
  });
}
