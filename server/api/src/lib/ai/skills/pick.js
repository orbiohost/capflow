// Which skill fits a request: by the words an admin gave it, in any language. No model is asked, so it
// costs nothing and gives the same answer every time. At most two, and none when nothing fits well.
import { stem, wordsOf } from '../../mcp/finder.js';

const keys = (s) => wordsOf(s).map(stem);
const WHOLE = 2, NEAR = 2; // a word is worth two; words of a phrase may have two others between them

/** How well one phrase fits: 0 = not. A phrase counts when all of its words are there, close together. */
function fit(phrase, text) {
  if (!phrase.length) return 0;
  const n = phrase.length;
  for (let i = 0; i + n <= text.length; i++) if (phrase.every((w, k) => text[i + k] === w)) return WHOLE * n + (n > 1 ? 1 : 0);
  if (n === 1) return 0;
  for (let i = 0; i < text.length; i++) {
    const part = text.slice(i, i + n + NEAR);
    if (phrase.every((w) => part.includes(w))) return WHOLE * n - 0.5;
  }
  return 0;
}

/** { score, words } of one skill. A phrase that starts with "-" keeps it away. */
export function scoreOf(skill, text) {
  const said = Array.isArray(text) ? text : keys(text), found = [];
  for (const w of skill.words || []) {
    const no = w.startsWith('-'), n = fit(keys(no ? w.slice(1) : w), said);
    if (n && no) return { score: 0, words: [] };
    if (n) found.push([n, w]);
  }
  found.sort((a, b) => b[0] - a[0]);
  return { score: found.length ? found[0][0] + 0.25 * Math.min(4, found.length - 1) : 0, words: found.map((f) => f[1]) };
}

const CRAFT = new Set(['craft', 'directions']);
/** The skills for a request, best first: [{ skill, score, words }]. Two never do the same job: one of them is about craft. */
export function pickSkills(skills, text, most = 2) {
  const said = keys(text);
  const found = skills.map((skill, i) => ({ skill, i, ...scoreOf(skill, said) })).filter((f) => f.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const out = [];
  for (const f of found) {
    if (out.length >= most) break;
    if (out.length && !CRAFT.has(f.skill.category) && !CRAFT.has(out[0].skill.category)) continue;
    if (out.some((o) => o.skill.category === 'directions' && f.skill.category === 'directions')) continue;
    out.push(f);
  }
  return out.map(({ i: _i, ...f }) => f);
}
