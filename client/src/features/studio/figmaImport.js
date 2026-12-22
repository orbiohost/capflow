/*
 * Import from Figma: reads a frame with the user's own Figma token and adds it as layers. The token
 * stays in this browser and only ever goes to api.figma.com; what the frame becomes is worked out
 * in @framity/shared/studio/figma.
 */
import { FigmaError, figmaLink, planFigma } from '@framity/shared/studio/figma';
import { addClips, importFiles, layerSpan } from './actions';
import { askChoice, askText } from './components/ui';
import { drawnSize } from './engine/layerMath';
import { frameSize, makeClip } from './model';
import { useStudio } from './store';

const S = () => useStudio.getState();
const TOKEN = 'capflow:figma:token';
const API = 'https://api.figma.com/v1';

export const figmaToken = () => {
  try { return localStorage.getItem(TOKEN) || ''; } catch { return ''; }
};
export const forgetFigmaToken = () => {
  try { localStorage.removeItem(TOKEN); } catch { /* private window */ }
};

class TokenError extends FigmaError {}

async function figma(path, token) {
  let r;
  try {
    r = await fetch(`${API}${path}`, { headers: { 'X-Figma-Token': token } });
  } catch {
    throw new FigmaError('Figma could not be reached. Check your connection and try again');
  }
  if (r.ok) return r.json();
  if (r.status === 403 || r.status === 401) throw new TokenError('Figma did not accept the token for this file. It may have run out, lack "File content: read", or belong to an account that can\'t open the file');
  if (r.status === 404) throw new FigmaError('Figma has no such file or frame, or your account can\'t open it');
  if (r.status === 429) throw new FigmaError('Figma is asking to slow down. Try again in a minute');
  throw new FigmaError(`Figma answered with an error (${r.status}). Try again later`);
}

/** The frame's node, and its name. */
async function readFrame({ file, node }, token) {
  const got = await figma(`/files/${file}/nodes?ids=${encodeURIComponent(node)}&geometry=paths`, token);
  const doc = got.nodes?.[node]?.document;
  if (!doc) throw new FigmaError('That frame is not in the file any more');
  // a link to a page: its first frame is not a good guess
  if (doc.type === 'CANVAS' || doc.type === 'DOCUMENT') throw new FigmaError('That link is to a whole page. Select one frame in Figma and copy the link to it');
  return doc;
}

/** The pictures of a frame as files in the project: ref -> media entry. Ones that can't be loaded are left out. */
async function loadPictures(file, refs, token, name) {
  const out = new Map();
  if (!refs.length) return out;
  const { meta } = await figma(`/files/${file}/images`, token);
  const files = await Promise.all(refs.map(async (ref, i) => {
    try {
      const url = meta?.images?.[ref];
      const blob = url && (await fetch(url).then((r) => (r.ok ? r.blob() : null)));
      if (!blob || !/^image\/(png|jpeg|gif|webp)$/.test(blob.type)) return null;
      return { ref, file: new File([blob], `${name} ${i + 1}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`, { type: blob.type }) };
    } catch {
      return null;
    }
  }));
  for (const f of files.filter(Boolean)) {
    const [entry] = await importFiles([f.file], 'Figma');
    if (entry) out.set(f.ref, entry);
  }
  return out;
}

/** Clip fields and place of a picture that covers a w x h box (px of a 1080-high frame), as Figma's Fill. */
export function coverBox(media, box, W, H) {
  const own = (media.width || 1) / (media.height || 1), want = box.w / box.h;
  const cut = own > want ? { l: (1 - want / own) / 2, r: (1 - want / own) / 2, t: 0, b: 0 } : { l: 0, r: 0, t: (1 - own / want) / 2, b: (1 - own / want) / 2 };
  const { dw } = drawnSize({ fit: 'contain' }, media, W, H);
  return { crop: cut, scale: (box.w * (H / 1080)) / (dw * (1 - cut.l - cut.r)) };
}

/** The clips of a planned frame, bottom first. */
export function figmaClips(plan, pictures, { W, H, duration }) {
  const wide = (W * 1080) / H;
  let missing = 0;
  const clips = plan.layers.flatMap((l) => {
    const media = l.picture && pictures.get(l.picture.ref);
    let kind = l.kind, extra = {}, scale = 1;
    if (l.picture && media) {
      const at = coverBox(media, l.picture, W, H);
      kind = media.type === 'gif' ? 'gif' : 'image';
      extra = { mediaId: media.id, crop: at.crop };
      scale = at.scale;
    } else if (l.picture) {
      // the picture could not be loaded: a grey box where it goes
      missing++;
      kind = 'shape';
      extra = { shape: { type: 'rect', w: l.picture.w, h: l.picture.h, fill: '#9ca3af', stroke: '#ffffff', strokeWidth: 0, anim: 'none' } };
    }
    const { crop, ...fields } = extra;
    const c = makeClip(kind, { name: l.name, duration, ...structuredClone(l.fields), ...fields });
    if (crop) c.crop = { ...c.crop, ...crop };
    Object.assign(c.transform, { x: l.x / wide, y: l.y / 1080, rotation: l.rotation, opacity: l.opacity, scale, scaleY: scale });
    return [c];
  });
  return { clips, missing };
}

/** Read the frame at `link` and add it. `add(clips, start)` puts the clips on the timeline. */
export async function importFigma(link, token, { start, duration, add }) {
  const at = figmaLink(link);
  if (!at?.node) throw new FigmaError(at ? 'That link is to the whole file. Select one frame in Figma, right-click it, Copy/Paste as > Copy link to selection' : 'That is not a link to a Figma file');
  const { width: W, height: H } = frameSize(S().doc.settings);
  const node = await readFrame(at, token);
  const plan = planFigma(node, W, H);
  const pictures = await loadPictures(at.file, plan.images, token, String(node.name || 'Figma').slice(0, 60));
  const { clips, missing } = figmaClips(plan, pictures, { W, H, duration });
  add(clips, start);
  return { name: node.name, layers: clips.length, fonts: plan.fonts, ...(plan.ignored.length ? { left_out: plan.ignored } : {}), ...(missing ? { missing_pictures: missing } : {}) };
}

const askToken = () => askText({
  title: 'Connect Figma', label: 'Personal access token', placeholder: 'figd_…', confirmLabel: 'Connect',
  message: 'In Figma: your picture > Settings > Security > Generate new token, with "File content: read" on. It is kept in this browser only and sent to nobody but Figma.',
  validate: (v) => (/^[\w-]{20,}$/.test(v) ? null : 'That does not look like a Figma token'),
});

/** Menu: Import from Figma. Asks for the token (the first time) and the link. */
export async function importFromFigma() {
  let token = figmaToken();
  if (!token) {
    token = await askToken();
    if (!token) return;
    try { localStorage.setItem(TOKEN, token); } catch { /* private window: asked again next time */ }
  }
  const link = await askText({
    title: 'Import from Figma', label: 'Link to a frame', placeholder: 'https://www.figma.com/design/…?node-id=…', confirmLabel: 'Import',
    message: 'In Figma, select a frame and copy the link to it (Ctrl + L). Text stays editable, and every layer can be animated.',
    validate: (v) => (figmaLink(v)?.node ? null : 'Paste the link to one frame: it has node-id in it'),
  });
  if (!link) return;
  S().notify('Reading the frame from Figma…');
  try {
    const span = S().prefs.editorMode === 'advanced' ? layerSpan() : { start: S().time, duration: 5 };
    const out = await importFigma(link, token, { start: span.start, duration: span.duration, add: addClips });
    const notes = [out.left_out && `left out: ${out.left_out.join(', ')}`, out.missing_pictures && `${out.missing_pictures} picture${out.missing_pictures > 1 ? 's' : ''} could not be loaded (grey boxes)`].filter(Boolean);
    S().notify(`Added "${out.name}": ${out.layers} layers${notes.length ? `. ${notes.join('. ')}` : ''}`);
  } catch (e) {
    if (e instanceof TokenError) {
      const next = await askChoice({ title: 'Figma', message: `${e.message}.`, options: [{ value: 'new', label: 'Use another token', primary: true }, { value: 'keep', label: 'Keep it', description: 'The link may be the problem' }] });
      if (next !== 'new') return;
      forgetFigmaToken();
      return importFromFigma();
    }
    if (!(e instanceof FigmaError)) console.error(e);
    S().notify(e.message, 'error');
  }
}
