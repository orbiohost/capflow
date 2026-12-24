/*
 * Files that hold layers (Photoshop, Illustrator / PDF, OpenEXR) become a composition with a layer for
 * each of theirs. Every reader gives the tree described in @framity/shared/studio/psd and the pictures
 * it names; addTree puts them in the project.
 */
import { addPsd } from '@framity/shared/studio/psd';
import { frameSize } from '@framity/shared/studio/model';
import { askChoice } from './components/ui';
import { importFile } from './media';
import { useStudio } from './store';

const S = () => useStudio.getState();

/** Add a read file. Resolves to the composition as a Media panel item: { id, type: 'comp', name, notes, layers }. */
export async function addTree({ tree, pictures }, name, folder, onProgress) {
  // only the pictures that are used, named after their layers
  const jobs = [];
  const walk = (nodes) => nodes.forEach((n) => {
    if (n.layers) walk(n.layers);
    if (n.text) delete n.picture;
    if (n.picture) jobs.push([n.picture, n.name]);
    if (n.mask) jobs.push([n.mask.picture, `${n.name} mask`]);
  });
  walk(tree.layers);
  const dir = folder || name.slice(0, 60), media = {};
  for (const [i, [key, label]] of jobs.entries()) {
    media[key] = await importFile(new File([pictures[key]], `${label.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60)}.png`, { type: 'image/png' }), dir);
    onProgress?.((i + 1) / jobs.length);
  }
  let out = null;
  S().commit((d) => {
    if (jobs.length && !(d.folders || []).includes(dir)) d.folders = [...(d.folders || []), dir];
    d.media.push(...Object.values(media));
    out = addPsd(d, tree, media, { name });
  });
  return { id: out.id, type: 'comp', name: out.name, notes: out.notes, layers: out.layers };
}

// ---- OpenEXR ---------------------------------------------------------------------------------------

/** Ask the EXR reader (exr.worker.js) for something in the file. */
export async function readExr(file, want) {
  const buffer = await file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./exr.worker.js', import.meta.url), { type: 'module' });
    const end = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = (e) => (e.data.error ? end(reject, new Error(e.data.error)) : end(resolve, e.data));
    w.onerror = (e) => end(reject, new Error(e.message || 'the reader did not start'));
    w.postMessage({ buffer, want }, [buffer]);
  });
}

/**
 * An EXR with more in it than a picture: asks whether to open its layers. Resolves to the items added,
 * null when cancelled, or undefined when it should come in as an ordinary picture.
 */
export async function importExr(file, folder, onProgress) {
  const look = await readExr(file, 'look').catch(() => null); // (the ordinary import says what is wrong)
  if (!look || (look.names.length < 2 && !look.crypto)) return undefined;
  const how = await askChoice({
    title: 'Layers in this file', message: `"${file.name}" holds ${look.names.length} layers${look.crypto ? ' and Cryptomatte mattes' : ''}.`,
    options: [
      { value: 'layers', label: 'Open all layers', description: `A composition with a layer each${look.crypto ? ', and a matte for every object' : ''}`, primary: true },
      { value: 'picture', label: 'Only the picture', description: 'Keeps its full light, for lighting 3D scenes too' },
    ],
  });
  if (!how) return null;
  if (how === 'picture') return undefined;
  onProgress?.(0.1);
  const got = await readExr(file, 'layers').catch((e) => { throw new Error(`${file.name}: ${e.message}`, { cause: e }); });
  return [await addTree(got, file.name.replace(/\.exr$/i, ''), folder, (f) => onProgress?.(0.4 + 0.6 * f))];
}

// ---- Illustrator and PDF -----------------------------------------------------------------------------

const MOST_PAGES = 20;

/** An .ai or .pdf file: a composition for its page, or for each of its artboards. Null when cancelled. */
export async function importPdf(file, folder, onProgress, { how, all } = {}) {
  const { openPdf } = await import('./pdfRead');
  const pdf = await openPdf(file);
  try {
    if (!how) {
      how = await askChoice({
        title: 'Open this drawing', message: `"${file.name}"${pdf.pages > 1 ? ` has ${pdf.pages} ${/\.ai/i.test(file.name) ? 'artboards' : 'pages'}` : ''}. What should its layers be?`,
        options: [
          { value: 'shapes', label: 'Shape layers', description: 'Stay sharp at any size, and you can change colours and points; text and photos become pictures', primary: true },
          { value: 'pictures', label: 'Pictures', description: 'A picture for each layer, exactly as drawn' },
        ],
      });
      if (!how) return null;
    }
    if (pdf.pages > 1 && all === undefined) {
      const pick = await askChoice({
        title: 'Which ones?', message: `${pdf.pages} in this file${pdf.pages > MOST_PAGES ? `; the first ${MOST_PAGES} can be opened` : ''}.`,
        options: [{ value: 'one', label: 'Only the first', primary: true }, { value: 'all', label: 'All of them', description: 'A composition each' }],
      });
      if (!pick) return null;
      all = pick === 'all';
    }
    const { width, height } = frameSize(S().doc.settings), count = all ? Math.min(pdf.pages, MOST_PAGES) : 1;
    const name = file.name.replace(/\.\w+$/, ''), items = [];
    for (let n = 1; n <= count; n++) {
      const got = await pdf.page(n, { shapes: how === 'shapes', long: Math.max(width, height) * 2 });
      const at = (f) => onProgress?.((n - 1 + f) / count);
      at(0.4);
      items.push(await addTree(got, count > 1 ? `${name} ${n}` : name, folder, (f) => at(0.4 + 0.6 * f)));
    }
    return items;
  } finally {
    pdf.close();
  }
}
