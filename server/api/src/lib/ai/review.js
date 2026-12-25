// A look at the finished video before the user sees it: the pictures an editor draws, the measured
// problems (text cut off, over each other, under the app's buttons), and Gemini's eye. What it may
// change is a short list of things in the plan; the video is then built again from the plan.
import { TOOLS_BY_NAME } from '../mcp/tools.js';
import { generate } from './gemini.js';
import { fill } from './plan.js';

const S = { type: 'string' }, N = { type: 'number' };
const FIXES = {
  type: 'object',
  properties: {
    fixes: {
      type: 'array', description: 'Only what is really wrong. Empty when the video is good. At most 6',
      items: {
        type: 'object',
        properties: {
          scene: { ...S, description: 'Scene id' },
          title: { ...S, description: 'Shorter or clearer words, or "-" to take the title away. Empty: leave it' },
          text: { ...S, description: 'The same for the second line' },
          focus_x: { ...N, description: 'The main thing is cut off at the side: where it is in the original picture, 0 left to 1 right. Else -1' },
          tag: { type: 'string', enum: ['keep', 'off'], description: 'off: the price tag covers something important' },
          photo: { type: 'string', enum: ['keep', 'original'], description: 'original: the background of the product photo in this card was removed badly: a part of the product is missing, or bits of the background are left' },
        },
        required: ['scene', 'title', 'text', 'focus_x', 'tag', 'photo'],
      },
    },
    cover: { ...N, description: 'The best second of the video for the cover picture: clear, attractive, with readable words' },
  },
  required: ['fixes', 'cover'],
};

const SYSTEM = 'You check a short video before it is shown to the person it was made for. The picture is a grid of moments with the time under each. Point out only what a viewer would notice: words cut off or on top of each other, a face or product cut off, a title that says the same as the card under it. Style is a matter of taste: leave it. Never change prices, names or phone numbers.';

/** { plan, fixed, cover, problems } of a saved project. plan is a changed copy, or the same one when nothing is wrong. */
export async function reviewVideo(user, projectId, plan, scenes, { model, job }) {
  const seen = await TOOLS_BY_NAME.get('review_video').run(user, { project_id: projectId });
  const problems = (seen.problems || []).map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).slice(0, 25);
  const [picture] = seen.$images || [];
  if (!picture) return { plan, fixed: 0, cover: null, problems };
  const list = scenes.map((s) => { const p = plan.scenes.find((x) => x.id === s.id); return `${s.id} ${s.start}-${Math.round((s.start + s.duration) * 100) / 100} ${s.type}: ${fill(p.title, plan.facts) || '(no title)'} | ${fill(p.text, plan.facts) || '(no text)'}`; });
  const { json } = await generate({
    model, job, schema: FIXES, system: SYSTEM,
    input: [
      { type: 'image', data: picture.data, mime_type: picture.mimeType, resolution: 'high' },
      { type: 'text', text: `Scenes (id, seconds, type, title | text):\n${list.join('\n')}\n\nMeasured, some of it may be on purpose:\n${problems.join('\n') || 'nothing'}` },
    ],
  });
  const next = structuredClone(plan);
  let fixed = 0;
  for (const f of (json.fixes || []).slice(0, 6)) {
    const s = next.scenes.find((x) => x.id === f.scene);
    if (!s || s.locked) continue;
    const before = JSON.stringify(s);
    for (const k of ['title', 'text']) {
      const v = String(f[k] || '').trim().slice(0, 120);
      // new words may be shorter, but a number in them must have been there before
      if (v === '-') s[k] = '';
      else if (v && (v.match(/\d+/g) || []).every((n) => fill(s[k], plan.facts).includes(n))) { s[k] = v; if (k === 'title') s.titleEdited = true; }
    }
    if (f.focus_x >= 0 && f.focus_x <= 1 && ['clip', 'talk', 'title'].includes(s.type)) s.focus = { x: f.focus_x, y: 0.5 };
    if (f.tag === 'off') s.tag = false;
    if (f.photo === 'original' && plan.cutout && ['product', 'products'].includes(s.type)) s.original = true;
    if (JSON.stringify(s) !== before) fixed++;
  }
  return { plan: fixed ? next : plan, fixed, cover: Number.isFinite(json.cover) ? json.cover : null, problems };
}
