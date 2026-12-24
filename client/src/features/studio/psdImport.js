/*
 * Photoshop files (PSD, PSB) as a composition with a layer for each of theirs. The file is read in a
 * worker (psd.worker.js); which clips it becomes is worked out in @framity/shared/studio/psd.
 */
import { googleFontCatalog } from '@/features/brand/fonts';
import { askChoice } from './components/ui';
import { addTree } from './layeredImport';

const MAX_MB = 600;

function readInWorker(buffer) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./psd.worker.js', import.meta.url), { type: 'module' });
    const end = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = (e) => (e.data.error ? end(reject, new Error(e.data.error)) : end(resolve, e.data));
    w.onerror = (e) => end(reject, new Error(e.message || 'the reader did not start'));
    w.postMessage({ buffer }, [buffer]);
  });
}

const WEIGHTS = [['extralight|ultralight', 200], ['thin|hairline', 100], ['semibold|demibold|demi', 600], ['extrabold|ultrabold', 800], ['black|heavy', 900], ['light', 300], ['medium', 500], ['bold', 700], ['regular|roman|normal|book', 400]];
/** "Montserrat-ExtraBoldItalic" -> { font: 'Montserrat', weight: 800, italic: true, found } */
export function fontFromPostScript(name, families) {
  const [head, ...rest] = String(name).split('-');
  const style = rest.join('').toLowerCase();
  const plain = head.replace(/(PS)?MT$/, '').toLowerCase().replace(/[\s_]/g, '');
  const hit = families.get(plain);
  const spaced = head.replace(/(PS)?MT$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2');
  return { font: hit || spaced, weight: WEIGHTS.find(([re]) => new RegExp(re).test(style))?.[1] || 400, italic: /italic|oblique/.test(style), found: !!hit };
}

/** Turn the words the worker read into text settings, and say which fonts are not ours. */
async function matchFonts(layers, notes) {
  const { list } = await googleFontCatalog();
  const families = new Map(list.map((f) => [f.family.toLowerCase().replace(/\s/g, ''), f.family]));
  const missing = new Set();
  const look = ({ font, bold, ...s }) => {
    if (!font) return { ...s, ...(bold ? { weight: 700 } : {}) };
    const f = fontFromPostScript(font, families);
    if (!f.found) missing.add(f.font);
    return { ...s, font: f.font, weight: bold ? Math.max(700, f.weight) : f.weight, italic: f.italic || !!s.italic };
  };
  const walk = (nodes) => nodes.forEach((n) => {
    if (n.layers) walk(n.layers);
    if (!n.words) return;
    const { runs, warped, ...t } = n.words;
    if (warped) return notes.push(`"${n.name}" is warped or on a path, so it stays a picture`);
    n.text = { ...look(t), runs: runs.map((r) => ({ ...r, style: look(r.style) })) };
  });
  walk(layers);
  if (missing.size) notes.push(`these fonts only show where they are installed: ${[...missing].join(', ')}`);
}

const hasWords = (nodes) => nodes.some((n) => n.words || (n.layers && hasWords(n.layers)));

/**
 * Add a Photoshop file to the project. text: 'edit' | 'picture' (asked when it isn't given and the
 * file has text). Resolves to the composition as a Media panel item, or null when cancelled.
 */
export async function importPsd(file, folder = '', { text, onProgress } = {}) {
  if (file.size > MAX_MB * 1048576) throw new Error(`${file.name}: Photoshop files up to ${MAX_MB} MB can be opened`);
  let got;
  try {
    got = await readInWorker(await file.arrayBuffer());
  } catch (e) {
    throw new Error(`${file.name}: this Photoshop file could not be read (${e.message})`, { cause: e });
  }
  const { tree, pictures } = got;
  onProgress?.(0.3);
  if (!text && hasWords(tree.layers)) {
    text = await askChoice({
      title: 'Text in this file', message: `"${file.name}" has text layers.`,
      options: [
        { value: 'picture', label: 'Keep the look', description: 'Text comes in as pictures, exactly as in Photoshop', primary: true },
        { value: 'edit', label: 'Editable text', description: 'You can change the words; letters may sit a little differently' },
      ],
    });
    if (!text) return null;
  }
  if (text === 'edit') await matchFonts(tree.layers, tree.notes);
  return { item: await addTree({ tree, pictures }, file.name.replace(/\.ps[db]$/i, ''), folder, (f) => onProgress?.(0.3 + 0.7 * f)) };
}
