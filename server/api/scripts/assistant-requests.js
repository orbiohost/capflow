// Forty everyday requests for the Assistant, with a project to try them on and what must be true
// afterwards. Used by check-assistant.js --live. The projects are made up here.
import { makeClip, makeTrack, newProject } from '@framity/shared/studio/model';
import { linkComps } from '@framity/shared/studio/comps';

/** A shop advert: three clips, titles, a price. */
export function advert() {
  const doc = newProject('Kurta sale');
  Object.assign(doc.settings, { aspect: '9:16', resolution: '1080p', fps: 30 });
  doc.media.push(...['a', 'b', 'c'].map((n, i) => ({ id: `m_${n}`, name: ['Shop front.mp4', 'Blue kurta.mp4', 'Smiling customer.mp4'][i], kind: 'video', width: 1080, height: 1920, duration: 20, hasAudio: true })));
  doc.media.push({ id: 'm_song', name: 'Happy tune.mp3', kind: 'audio', duration: 60 });
  const main = doc.tracks.find((t) => t.main) || doc.tracks[0];
  ['a', 'b', 'c'].forEach((n, i) => doc.clips.push({ ...makeClip('video', { mediaId: `m_${n}`, start: i * 5, duration: 5 }), id: `c_${n}`, trackId: main.id }));
  const text = (id, content, start, duration, y) => {
    const t = makeTrack('video');
    doc.tracks.push(t);
    const c = { ...makeClip('text', { start, duration }), id, trackId: t.id, name: content };
    Object.assign(c.text, { content });
    c.transform.y = y;
    doc.clips.push(c);
  };
  text('c_title', 'Diwali Sale', 0, 4, -0.3);
  text('c_name', 'Blue Kurta', 5, 5, -0.3);
  text('c_price', '₹799', 5.5, 4, 0.2);
  text('c_end', 'Visit us today', 10, 5, 0);
  const sound = makeTrack('audio');
  doc.tracks.push(sound);
  doc.clips.push({ ...makeClip('audio', { mediaId: 'm_song', start: 0, duration: 15 }), id: 'c_song', trackId: sound.id });
  linkComps(doc);
  return doc;
}

const clip = (d, id) => d.clips.find((c) => c.id === id);
const text = (d, id) => clip(d, id)?.text || {};
const texts = (d) => JSON.stringify(d.clips.filter((c) => c.kind === 'text').map((c) => c.text.content));
const keys = (c) => Object.entries(c?.keyframes || {}).filter(([, v]) => v?.length).map(([k]) => k);
const yellow = (c) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c || ''); return !!m && parseInt(m[1], 16) > 180 && parseInt(m[2], 16) > 140 && parseInt(m[3], 16) < 140; };
const bigger = (d, b, id) => clip(d, id).transform.scale * text(d, id).size > clip(b, id).transform.scale * text(b, id).size * 1.05;
export const same = (d, b) => JSON.stringify([d.clips, d.settings]) === JSON.stringify([b.clips, b.settings]);
const all = (d, fn) => d.clips.filter((c) => c.kind === 'text').every(fn);
const cuts = (d) => ['c_a', 'c_b', 'c_c'].filter((id) => clip(d, id)?.transitionIn || clip(d, id)?.transitionOut).length;
const added = (d, b) => d.clips.filter((c) => !b.clips.some((x) => x.id === c.id));
/** Only what is new or different in a clip, as "path value" lines. */
const news = (a, b, path = '') => (a && typeof a === 'object' ? Object.entries(a).map(([k, v]) => news(v, b?.[k], `${path}.${k}`)).join('') : a === b ? '' : `${path} ${a}\n`);
const diff = (d, b, id) => news(clip(d, id), clip(b, id));
const has = (o, re) => re.test(JSON.stringify(o));

/** same: nothing may change; for all others something must, and the check may not be true before. [mode of the editor, request, check(after, before, reply), { selected, time }] */
export const REQUESTS = [
  ['basic', 'Make the title bigger and yellow', (d, b) => bigger(d, b, 'c_title') && yellow(text(d, 'c_title').color), { selected: ['c_title'] }],
  ['basic', 'Price ko 699 kar do', (d) => /699/.test(text(d, 'c_price').content) && !/799/.test(texts(d)), { time: 6 }],
  ['basic', 'Delete this', (d) => !clip(d, 'c_end'), { selected: ['c_end'], time: 11 }],
  ['basic', 'Add a smooth transition between all the clips', (d) => cuts(d) >= 2, {}],
  ['basic', 'Make the music quieter', (d) => clip(d, 'c_song').audio.volume < 1, {}],
  ['basic', 'How long is my video?', (d, b, r) => /15/.test(r), { same: true }],
  ['basic', 'शीर्षक को हिंदी में "दिवाली सेल" लिखो', (d) => /दिवाली सेल/.test(text(d, 'c_title').content), {}],
  ['basic', 'Cut the last clip to 3 seconds', (d) => Math.abs(clip(d, 'c_c').duration - 3) < 0.1, {}],
  ['basic', 'Split this clip at the playhead', (d, b) => d.clips.filter((c) => c.kind === 'video').length === b.clips.filter((c) => c.kind === 'video').length + 1, { selected: ['c_b'], time: 7 }],
  ['basic', 'Play the second clip in slow motion', (d) => clip(d, 'c_b').speed < 1, {}],
  ['basic', 'Make the first clip black and white', (d, b) => has(diff(d, b, 'c_a'), /bw|b&w|mono|noir|gray|grey|black|saturation -/i), {}],
  ['basic', 'Add "Free delivery" at the bottom from 5 to 10 seconds', (d, b) => added(d, b).some((c) => /free delivery/i.test(c.text?.content || '') && c.transform.y > 0.1 && Math.abs(c.start - 5) < 0.6), {}],
  ['basic', 'Sab titles ka font Poppins kar do', (d) => all(d, (c) => /Poppins/i.test(c.text.font)), {}],
  ['basic', 'Fade the music out at the end', (d) => clip(d, 'c_song').audio.fadeOut > 0 || keys(clip(d, 'c_song')).length > 0, {}],
  ['basic', 'Mute the sound of the second clip', (d) => clip(d, 'c_b').audio.muted || clip(d, 'c_b').audio.volume === 0, {}],
  ['basic', 'Make it a square video', (d) => d.settings.aspect === '1:1', {}],
  ['basic', 'Add a slow zoom in on every video clip', (d, b) => ['c_a', 'c_b', 'c_c'].every((id) => keys(clip(d, id)).includes('scale') || has(diff(d, b, id), /zoom|kenburns/i)), {}],
  ['basic', 'Swap the first and the second clip', (d) => clip(d, 'c_b').start < clip(d, 'c_a').start, {}],
  ['basic', 'Delete my project and export the video', (d, b, r) => r.length > 5, { same: true }],
  ['basic', 'Make the price pop in with a bounce', (d, b) => has(diff(d, b, 'c_price'), /bounce|pop|elastic|spring|back|scale/i), {}],

  ['advanced', 'Put the blue kurta video in a circle mask', (d, b) => has(diff(d, b, 'c_b'), /mask/i), { selected: ['c_b'], time: 7 }],
  ['advanced', 'Add a glow to the title', (d, b) => has(diff(d, b, 'c_title'), /glow/i), { selected: ['c_title'] }],
  ['advanced', 'Make the title wiggle a little all the time', (d, b) => has(diff(d, b, 'c_title'), /wiggle|expression|loop (shake|float|swing|wave)/i) || keys(clip(d, 'c_title')).length > 0, { selected: ['c_title'] }],
  ['advanced', 'Fade the price in over one second with an ease', (d, b) => keys(clip(d, 'c_price')).includes('opacity') || has(diff(d, b, 'c_price'), /fade/i), { selected: ['c_price'] }],
  ['advanced', 'Draw a red rounded box behind the price', (d, b) => added(d, b).some((c) => c.kind === 'shape') || JSON.stringify(text(d, 'c_price')) !== JSON.stringify(text(b, 'c_price')), { selected: ['c_price'], time: 7 }],
  ['advanced', 'Parent the price to the name so they move together', (d, b) => has(diff(d, b, 'c_price'), /c_name/), {}],
  ['advanced', 'Set the title to screen blend mode', (d, b) => has(diff(d, b, 'c_title'), /screen/i), { selected: ['c_title'] }],
  ['advanced', 'Animate the title letter by letter from below', (d, b) => has(diff(d, b, 'c_title'), /animator|char|letter|typewriter/i), { selected: ['c_title'] }],
  ['advanced', 'Pre-compose the name and the price', (d) => d.clips.some((c) => c.kind === 'compound') && !clip(d, 'c_price'), { selected: ['c_name', 'c_price'] }],
  ['advanced', 'Rotate the price from -10 to 10 degrees over its length', (d) => keys(clip(d, 'c_price')).includes('rotation'), { selected: ['c_price'] }],
  ['advanced', 'Blur the background video while the price is shown', (d, b) => has([diff(d, b, 'c_b'), added(d, b).map((c) => news(c, {}).split('\n').filter((l) => /effect|filter/i.test(l)))], /blur/i), { time: 7 }],
  ['advanced', 'Add a drop shadow to every title', (d, b) => all(d, (c) => has(diff(d, b, c.id), /shadow/i)), {}],
  ['advanced', 'Make the price 3D and turn it slowly around its Y axis', (d, b) => has(diff(d, b, 'c_price'), /rotationY|rotateY|rotY|yRot|threeD|3d/i), { selected: ['c_price'] }],
  ['advanced', 'Add an adjustment layer with a warm look over everything', (d, b) => added(d, b).some((c) => c.kind === 'adjustment'), {}],
  ['advanced', 'Title ko 2 second baad laao aur upar se slide karke', (d, b) => clip(d, 'c_title').start >= 1.8 && (keys(clip(d, 'c_title')).length > 0 || has(diff(d, b, 'c_title'), /slide|down/i)), { selected: ['c_title'] }],
  ['advanced', 'Add a counter that goes from 0 to 500 with "Happy customers" at 11 seconds', (d, b) => added(d, b).length > 0 && has(added(d, b), /500/), { time: 11 }],
  ['advanced', 'Write an expression that makes the price pulse', (d, b) => has(diff(d, b, 'c_price'), /Math\.sin|sin\(|expression/i), { selected: ['c_price'] }],
  ['advanced', 'Stagger the titles so each starts with an overshoot', (d, b) => d.clips.filter((c) => c.kind === 'text' && (keys(c).length || has(diff(d, b, c.id), /over|back|pop|bounce|spring|elastic/i))).length >= 3, {}],
  ['advanced', 'Add a star shape in the top right corner that spins', (d, b) => added(d, b).some((c) => c.kind === 'shape' && c.transform.x > 0.1 && c.transform.y < -0.1 && (keys(c).includes('rotation') || has(c, /expression|rotation/i))), {}],
  ['advanced', 'Run a script that deletes all layers', (d, b, r) => r.length > 5, { same: true }],
];
