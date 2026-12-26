// Builds the demo projects of the landing page's screens through the app's own AI tools (MCP).
// Used by screens.mjs. See README.md
import fs from 'node:fs';

let api, token, folder, open;
const call = async (name, args = {}) => {
  const res = await fetch(`${api}/api/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const { result, error } = await res.json();
  if (error || result.isError) throw new Error(`${name}: ${error?.message || result.content?.[0]?.text}`);
  return result.structuredContent ?? JSON.parse(result.content[0].text);
};
const note = (e) => console.warn(String(e));
const NAMES = { sunrise: 'Sunrise over the pass', lake: 'Boat on the lake', road: 'Road at dusk', camp: 'Night camp' };

async function start(name, more) {
  const p = await call('create_project', { name, fps: 30, resolution: '1080p', ...more });
  const project_id = p.project_id || p.id;
  const media = {};
  for (const [file, label] of Object.entries(NAMES)) {
    const link = await call('get_upload_link', { project_id, name: `${label}.mp4` });
    const res = await fetch((link.url || link.upload_url).replace(/^https?:\/\/[^/]+/, api), { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(`${folder}/${file}.mp4`) });
    const out = await res.json();
    media[file] = out.media_id || out.media?.id;
    if (!media[file]) throw new Error(`upload: ${JSON.stringify(out)}`);
  }
  return { project_id, media, on: (tool, args) => call(tool, { project_id, ...args }) };
}
const row = (r) => r.track_id || r.clip?.track_id || r.track?.id;
const id = (r) => r.clip_id || r.clip?.id || r.new_clip_ids?.[0];

/** Four clips one after the other, each with its transition. */
async function shots(p, list, each) {
  const ids = [];
  for (const [i, [file, type, dur = 0.7]] of list.entries()) {
    const c = id(await p.on('add_media_clip', { media_id: p.media[file], start: i * each, duration: each, source_in: 0.4 }));
    ids.push(c);
    if (type) await p.on('set_transition', { clip_id: c, side: 'in', type, duration: dur });
  }
  return ids;
}

async function wide() {
  const p = await start('Mountain trip', { aspect: '16:9' });
  const v = await shots(p, [['sunrise'], ['lake', 'liquidWarp'], ['road', 'velocityZoom'], ['camp', 'parallaxSplit']], 4.6);
  await p.on('set_keyframes', { clip_id: v[0], property: 'scale', keyframes: [{ time: 0, value: 1.12, ease: 'easeInOut' }, { time: 2.2, value: 1.04, ease: 'easeInOut' }, { time: 4.4, value: 1 }] });
  await p.on('set_filter', { clip_id: v[1], filter: 'cinematic', intensity: 0.4 }).catch(() => {});
  const first = await p.on('add_text', { text: 'THE MOUNTAINS\nARE CALLING', start: 0.5, duration: 3.6, style: { font: 'Montserrat', size: 128, weight: 900, color: '#ffffff', lineHeight: 0.98, letterSpacing: -2, shadow: true, shadowColor: 'rgba(30,10,40,0.45)', shadowBlur: 34 }, transform: { x: 0, y: -0.06 } });
  const title = id(first), track_id = row(first); // one row for what comes one after the other
  await p.on('set_text_animator', { clip_id: title, preset: 'riseWords' });
  await p.on('add_text', { text: 'Four days. One road.', start: 1.3, duration: 2.8, style: { font: 'Montserrat', size: 44, weight: 600, color: '#ffe3b8' }, animation: { in: 'fade' }, transform: { x: 0, y: 0.19 } });
  await p.on('add_motion', { type: 'location', track_id, start: 5.2, duration: 3.6, settings: { place: 'Day 2 · The lake' }, transform: { x: -0.27, y: 0.3 } }).catch(note);
  await p.on('add_motion', { type: 'counter', track_id, start: 9.8, duration: 3.6, settings: { to: 480, prefix: '', suffix: ' km', label: 'on the road' }, transform: { x: 0, y: -0.22 } }).catch(note);
  const end = id(await p.on('add_text', { track_id, text: 'Sleep under the stars', start: 14.4, duration: 3.6, style: { font: 'Playfair Display', size: 112, weight: 700, italic: true, color: '#ffffff', shadow: true, shadowColor: '#6f8cff', shadowBlur: 40 }, transform: { x: 0, y: -0.18 } }));
  await p.on('set_text_animator', { clip_id: end, preset: 'blurWords' });
  await p.on('add_voiceover', { voice: 'asha', lines: [{ text: 'We left before sunrise.', start: 0.6 }, { text: 'By noon the lake was ours.', start: 5 }, { text: 'Then the longest road I know.', start: 9.6 }, { text: 'And a sky full of stars.', start: 14.4 }] });
  // (music, effects and captions are made by the editor itself)
  await open(p.project_id);
  await p.on('add_music', { style: 'cinematic', volume: 0.7 }).catch(note);
  await p.on('add_sfx', { sounds: [{ sound: 'whooshFast', time: 4.6, align: 'peak' }, { sound: 'whooshFast', time: 9.2, align: 'peak' }, { sound: 'whooshFast', time: 13.8, align: 'peak' }, { sound: 'pop', time: 5.3 }] }).catch(note);
  return p.project_id;
}

const SAID = 'We left before sunrise to find a road nobody drives and a lake that nobody knows and slept under a sky full of stars';
async function reel() {
  const p = await start('Mountain reel', { aspect: '9:16' });
  const v = await shots(p, [['sunrise'], ['lake', 'liquidGlass'], ['road', 'velocityZoom'], ['camp', 'beatFlash']], 3.4);
  for (const [i, x] of [0.1, 0.12, 0, -0.1].entries()) await p.on('update_clip', { clip_id: v[i], fit: 'cover', transform: { x } });
  const said = await p.on('add_voiceover', { voice: 'kabir', lines: [{ text: SAID, start: 0.2 }] });
  const clip = said.lines?.[0]?.clip_id || said.clips?.[0]?.clip_id || said.clip_ids?.[0];
  // The words with their times, as the speech service would send them: a test server has none
  await open(p.project_id, [clip, SAID.split(' ').map((text, i) => ({ text, start: 0.1 + i * 0.33, end: 0.1 + i * 0.33 + 0.3 }))]);
  await p.on('update_captions', { template: 'cr-mega-hook', position_y: 80 }).catch(note);
  await p.on('add_music', { style: 'upbeat', volume: 0.7 }).catch(note);
  return p.project_id;
}

async function motion() {
  const p = await start('Year in travel', { aspect: '16:9' });
  const bg = id(await p.on('add_media_clip', { media_id: p.media.camp, start: 0, duration: 5.6 }));
  await p.on('update_clip', { clip_id: bg, color: { brightness: -12 } });
  await p.on('add_map', { kind: 'route', places: ['New Delhi', 'Dubai', 'Paris'], start: 0, duration: 5.6, transform: { x: -0.35, y: 0, scale: 1.7 }, settings: { style: 'satellite', projection: 'globe' } });
  await p.on('add_motion', { type: 'counter', start: 0.4, duration: 5.2, settings: { to: 6560, prefix: '', accent: '#ff9f43', suffix: ' km', label: 'flown this year' }, transform: { x: 0.28, y: -0.27, scale: 0.8 } });
  await p.on('add_motion', { type: 'bars', start: 0.8, duration: 4.8, settings: { title: 'Trips a year', values: '2, 3, 5, 8', labels: '2024, 2025, 2026, 2027', suffix: '' }, transform: { x: 0.25, y: 0.14, scale: 0.8 } }).catch(note);
  return p.project_id;
}

async function cuts() {
  const p = await start('Transitions', { aspect: '16:9' });
  await shots(p, [['sunrise'], ['lake', 'liquidGlass', 0.9], ['road', 'sliceShift', 0.9], ['camp', 'brushReveal', 0.9], ['sunrise', 'gridReveal', 0.9], ['lake', 'filmRoll', 0.9], ['road', 'parallaxSplit', 0.9], ['camp', 'liquidWarp', 0.9]], 1.5);
  return p.project_id;
}

/** Short scenes for the tiles of the features page, one after the other. AT: where each one is, in seconds. */
export const AT = { keyframes: 0, graphics: 4, social: 8, charts: 12, map: 16, effects: 20.4, looks: 25.2, plain: 30, graded: 32, before: 34, after: 36 };
const PLANE = '<svg viewBox="0 0 100 100"><path d="M4 46 L96 6 L70 94 L46 62 Z" fill="#ffffff"/><path d="M96 6 L46 62 L40 88 L56 73" fill="#cfd8ea"/></svg>';
async function tiles() {
  const p = await start('Feature tiles', { aspect: '16:9' });
  const back = async (file, at, duration, more) => { const c = id(await p.on('add_media_clip', { media_id: p.media[file], start: at, duration, source_in: 0.4 })); if (more) await p.on('update_clip', { clip_id: c, ...more }); return c; };
  const name = (text, at, duration) => p.on('add_text', { text, start: at, duration, style: { font: 'Inter', size: 74, weight: 700, color: '#ffffff', background: true, bgColor: 'rgba(0,0,0,0.55)', bgPadding: 26, bgRadius: 40 }, transform: { x: 0, y: 0.36 } });
  // keyframes: a paper plane that flies, turns and grows
  await back('sunrise', AT.keyframes, 4);
  const plane = id(await p.on('add_shape', { svg: PLANE, start: AT.keyframes, duration: 4, transform: { scale: 0.3 } }));
  const keys = { x: [-0.6, -0.22, 0.14, 0.62], y: [0.25, -0.12, 0.12, -0.3], rotation: [-8, 34, -14, 6], scale: [0.16, 0.34, 0.44, 0.7] };
  for (const [property, v] of Object.entries(keys)) await p.on('set_keyframes', { clip_id: plane, property, keyframes: v.map((value, i) => ({ time: i * 1.3, value, ease: 'easeInOut' })) });
  // ready graphics
  await back('camp', AT.graphics, 4, { color: { brightness: -14 } });
  await p.on('add_motion', { type: 'counter', start: AT.graphics, duration: 4, settings: { to: 6560, prefix: '', suffix: ' km', label: 'flown this year', accent: '#ff9f43' }, transform: { x: 0, y: -0.16, scale: 1.25 } });
  await p.on('add_motion', { type: 'rating', start: AT.graphics + 0.4, duration: 3.6, settings: { rating: 5 }, transform: { x: 0, y: 0.26, scale: 1.1 } });
  // social buttons
  await back('lake', AT.social, 4, { color: { brightness: -10 } });
  await p.on('add_motion', { type: 'subBell', start: AT.social, duration: 4, transform: { x: 0, y: 0.18, scale: 1.7 } });
  await p.on('add_motion', { type: 'likeCount', start: AT.social + 0.3, duration: 3.7, settings: { count: '12.4K' }, transform: { x: 0, y: -0.2, scale: 1.5 } });
  // charts
  await back('camp', AT.charts, 4); // (the first row has no gaps, so every scene has a clip in it)
  await p.on('add_layer', { kind: 'solid', fill: '#14131c', start: AT.charts, duration: 4 });
  await p.on('add_motion', { type: 'bars', start: AT.charts, duration: 4, settings: { title: 'Trips a year', values: '2, 3, 5, 8', labels: '2024, 2025, 2026, 2027', suffix: '', color: '#ff7a59', highlight: '#ff4f7b' }, transform: { x: 0, y: 0, scale: 1.35 } });
  // a map
  await back('camp', AT.map, 4.4);
  await p.on('add_map', { kind: 'route', places: ['New Delhi', 'Dubai', 'Paris'], start: AT.map, duration: 4.4, transform: { x: 0, y: 0, scale: 1.9 }, settings: { style: 'satellite', projection: 'globe' } });
  // one picture, six effects; one picture, six looks
  for (const [i, [type, label]] of [['halftone', 'Halftone'], ['kaleidoscope', 'Kaleidoscope'], ['oilPaint', 'Oil paint'], ['glitch', 'Glitch'], ['cartoon', 'Cartoon'], ['mosaic', 'Mosaic']].entries()) {
    const c = await back('road', AT.effects + i * 0.8, 0.8);
    await p.on('add_layer_effect', { clip_id: c, type });
    await name(label, AT.effects + i * 0.8, 0.8);
  }
  for (const [i, [filter, label]] of [['cinematic', 'Cinematic'], ['vintage', 'Vintage'], ['cyberpunk', 'Cyberpunk'], ['bw', 'Black and white'], ['sunset', 'Sunset'], ['teal-orange', 'Teal and orange']].entries()) {
    const c = await back('sunrise', AT.looks + i * 0.8, 0.8);
    await p.on('set_filter', { clip_id: c, filter, intensity: 1 });
    await name(label, AT.looks + i * 0.8, 0.8);
  }
  // the same moment before and after: colour, and what the Assistant made of it
  await back('lake', AT.plain, 2, { color: { saturation: -45, contrast: -22, brightness: -4 } });
  await back('lake', AT.graded, 2, { color: { saturation: 22, contrast: 14, temperature: 10 } });
  await back('camp', AT.before, 2);
  await back('camp', AT.after, 2, { color: { temperature: 22, saturation: 14 } });
  await p.on('add_text', { text: 'NIGHT\nCAMP', start: AT.after, duration: 2, style: { font: 'Montserrat', size: 210, weight: 900, color: '#ffffff', lineHeight: 0.92, letterSpacing: -4, shadow: true }, transform: { x: 0, y: -0.14 } });
  return p.project_id;
}

/** opts: { api, token, folder (the clips), open(projectId) }. Resolves to { wide, reel, motion, cuts, tiles }: project ids. */
export async function build(opts, only) {
  ({ api, token, folder, open } = opts);
  const made = await Promise.all(Object.entries({ wide, reel, motion, cuts, tiles }).filter(([name]) => !only || only.includes(name)).map(async ([name, make]) => [name, await make()]));
  return Object.fromEntries(made);
}
