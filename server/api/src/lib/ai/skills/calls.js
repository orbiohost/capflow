// How to call the tools a skill names, in one short line each. Without it Lune High spends a paid step on
// find_tools just to read their arguments.
const SKIP = new Set(['project_id', 'base_version', 'comp_id', 'track_id']);
const kind = (s, deep = 0) => {
  if (!s) return '';
  if (s.enum) return s.enum.length <= 8 ? s.enum.filter((v) => v !== null).join('|') : 'text';
  if (s.anyOf) return kind(s.anyOf[0], deep);
  if (s.type === 'array') return `[${kind(s.items, deep)}]`;
  if (s.type === 'object') return s.properties && deep < 1 ? `{${Object.entries(s.properties).slice(0, 7).map(([k, v]) => `${k}: ${kind(v, deep + 1)}`).join(', ')}}` : '{}';
  return { number: '0.0', integer: '0', boolean: 'true', string: 'text' }[[s.type].flat()[0]] || 'text';
};
const MOST = 330;
export function callOf(tool) {
  const need = new Set(tool.inputSchema.required || []), all = Object.entries(tool.inputSchema.properties || {}).filter(([k]) => !SKIP.has(k));
  let line = '';
  for (const [k, s] of [...all.filter(([k]) => need.has(k)), ...all.filter(([k]) => !need.has(k))]) {
    const next = `${line ? ', ' : ''}${k}${need.has(k) ? '*' : ''}: ${kind(s)}`;
    if (line.length + next.length > MOST) { line += ', …'; break; }
    line += next;
  }
  return `${tool.name}(${line})`;
}
/** Words with an underscore: names of tools and their settings. */
export const namesIn = (text) => [...new Set(String(text || '').match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) || [])];
