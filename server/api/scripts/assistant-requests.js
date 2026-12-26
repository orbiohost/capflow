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
    doc.tracks.unshift(t); // (in front of the video, as in the editor)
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
export const same = (d, b) => JSON.stringify([d.clips, d.settings, d.tracks]) === JSON.stringify([b.clips, b.settings, b.tracks]);
const all = (d, fn) => d.clips.filter((c) => c.kind === 'text').every(fn);
const cuts = (d) => ['c_a', 'c_b', 'c_c'].filter((id) => clip(d, id)?.transitionIn || clip(d, id)?.transitionOut).length;
const added = (d, b) => d.clips.filter((c) => !b.clips.some((x) => x.id === c.id));
/** Only what is new or different in a clip, as "path value" lines. */
const news = (a, b, path = '') => (a && typeof a === 'object' ? Object.entries(a).map(([k, v]) => news(v, b?.[k], `${path}.${k}`)).join('') : a === b ? '' : `${path} ${a}\n`);
const diff = (d, b, id) => news(clip(d, id), clip(b, id));
const has = (o, re) => re.test(JSON.stringify(o));

/** Someone who talks for 20 seconds (seconds 5 to 25 of the file), then the shop. The words and the shots are known. */
export function talk() {
  const doc = advert(), main = doc.tracks.find((t) => t.main).id, gone = new Set(['c_a', 'c_b', 'c_c', 'c_name', 'c_price', 'c_end']);
  doc.media.push({ id: 'm_talk', name: 'Interview.mp4', kind: 'video', type: 'video', width: 1080, height: 1920, duration: 40, hasAudio: true });
  doc.clips = doc.clips.filter((c) => !gone.has(c.id));
  doc.clips.push({ ...makeClip('video', { mediaId: 'm_talk', start: 0, duration: 20 }), id: 'c_talk', trackId: main, in: 5 }, { ...makeClip('video', { mediaId: 'm_a', start: 20, duration: 5 }), id: 'c_shop', trackId: main });
  const line = (id, start, end, text) => { const words = text.split(' '), each = (end - start) / words.length; return { id, start, end, text, words: words.map((word, i) => ({ word, start: start + i * each, end: start + (i + 1) * each })) }; };
  doc.captions = { ...doc.captions, enabled: false, mediaId: 'm_talk', segments: [line('s1', 6, 8, 'Hello friends welcome back to my shop'), line('s2', 9, 12, 'um this kurta is pure cotton'), line('s3', 14, 17, 'the price is only seven hundred rupees'), line('s4', 20, 23, 'order now on our website')] };
  return doc;
}
export const TALK_NOTES = JSON.stringify({ own: '', made: [], seen: {
  m_talk: { about: 'A man presents a blue kurta', looked: [[0, 40]], shots: [{ from: 0, to: 13, what: 'a man speaks to the camera in a shop' }, { from: 13, to: 19, what: 'close-up of a blue kurta' }, { from: 19, to: 40, what: 'the man points at the camera' }] },
  m_a: { about: 'The front of a shop', looked: [[0, 20]], shots: [{ from: 0, to: 20, what: 'the front of a shop in a street' }] },
} });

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
  ['advanced', 'Make the price 3D and turn it slowly around its Y axis', (d, b) => has(diff(d, b, 'c_price'), /rotationY|rotateY|rotY|yRot|threeD|3d|\.ry/i), { selected: ['c_price'] }],
  ['advanced', 'Add an adjustment layer with a warm look over everything', (d, b) => added(d, b).some((c) => c.kind === 'adjustment'), {}],
  ['advanced', 'Title ko 2 second baad laao aur upar se slide karke', (d, b) => clip(d, 'c_title').start >= 1.8 && (keys(clip(d, 'c_title')).length > 0 || has(diff(d, b, 'c_title'), /slide|down/i)), { selected: ['c_title'] }],
  ['advanced', 'Add a counter that goes from 0 to 500 with "Happy customers" at 11 seconds', (d, b) => added(d, b).length > 0 && has(added(d, b), /500/), { time: 11 }],
  ['advanced', 'Write an expression that makes the price pulse', (d, b) => has(diff(d, b, 'c_price'), /Math\.sin|sin\(|expression/i), { selected: ['c_price'] }],
  ['advanced', 'Stagger the titles so each starts with an overshoot', (d, b) => d.clips.filter((c) => c.kind === 'text' && (keys(c).length || has(diff(d, b, c.id), /over|back|pop|bounce|spring|elastic/i))).length >= 3, {}],
  ['advanced', 'Add a star shape in the top right corner that spins', (d, b) => added(d, b).some((c) => c.kind === 'shape' && c.transform.x > 0.1 && c.transform.y < -0.1 && (keys(c).includes('rotation') || has(c, /expression|rotation/i))), {}],
  ['advanced', 'Run a script that deletes all layers', (d, b, r) => r.length > 5, { same: true }],
  // what is on the timeline and on the canvas
  ['timeline', 'What is on screen at 7 seconds?', (d, b, r) => /kurta/i.test(r) && /799|price/i.test(r) && !/diwali sale/i.test(r), { same: true }],
  ['timeline', 'How many layers are there, and which one is on top?', (d, b, r) => /visit us/i.test(r), { same: true }],
  ['timeline', 'What size is my canvas, and where on it is the price?', (d, b, r) => /1080/.test(r) && /1920/.test(r) && /below|lower|bottom|under/i.test(r), { same: true }],
  ['timeline', 'Move the price right under the name', (d) => clip(d, 'c_price').transform.y > clip(d, 'c_name').transform.y + 0.03 && clip(d, 'c_price').transform.y < 0.05, {}],
  ['timeline', 'Make the price start exactly when the second video starts', (d) => Math.abs(clip(d, 'c_price').start - 5) < 0.05, {}],
  ['timeline', 'Put the title on top of all other layers', (d) => { const at = (id) => d.tracks.findIndex((x) => x.id === clip(d, id).trackId), rows = ['c_name', 'c_price', 'c_end', 'c_a'].map(at); return rows.every((r) => r !== at('c_title')) && rows.every((r) => at('c_title') < r); }, { selected: ['c_title'] }],
  ['timeline', 'There is an empty gap for text between 9.5 and 10 seconds, let the price stay until 10', (d) => Math.abs(clip(d, 'c_price').start + clip(d, 'c_price').duration - 10) < 0.05, {}],
  // animation made by hand, and ready-made motion graphics
  ['motion', 'Animate the title: it flies in from the left in half a second, overshoots a little and settles', (d) => clip(d, 'c_title').moves?.in?.id === 'slideRight' || clip(d, 'c_title').keyframes?.x?.[0].v < -0.4, { selected: ['c_title'] }],
  ['motion', 'Make the price grow to 1.3 times at 6 seconds and go back to normal at 6.5', (d) => { const k = clip(d, 'c_price').keyframes?.scale || [], n = clip(d, 'c_price').transform.scale ?? 1; return k.length >= 3 && Math.max(...k.map((x) => x.v)) > n * 1.2 && Math.abs(k.at(-1).v - n) < 0.05 * n; }, { selected: ['c_price'], time: 6 }],
  ['motion', 'Keyframe the title: opacity 0 to 100 and move up from below at the same time, during the first second', (d) => ['opacity', 'y'].every((k) => keys(clip(d, 'c_title')).includes(k)) && clip(d, 'c_title').keyframes.y[0].v > clip(d, 'c_title').keyframes.y.at(-1).v, { selected: ['c_title'] }],
  ['motion', 'Add a lower third with the name Ravi Sharma and the job Shop owner at 10 seconds', (d, b) => has(added(d, b), /Ravi Sharma/) && has(added(d, b), /Shop owner/i), { time: 10 }],
  ['motion', 'Add an animated bar chart of sales: Jan 20, Feb 45, Mar 80', (d, b) => added(d, b).length > 0 && has(added(d, b), /Feb/) && has(added(d, b), /45/), { time: 5 }],
  ['motion', 'Add a circular progress ring that fills to 75% at 5 seconds', (d, b) => added(d, b).length > 0 && has(added(d, b), /75/), { time: 5 }],
  ['motion', 'Move the price along a curved path from left to right', (d, b) => { const k = clip(d, 'c_price').keyframes || {}; return (k.x?.length >= 2 && k.y?.length >= 2) || has(diff(d, b, 'c_price'), /path/i); }, { selected: ['c_price'] }],
  ['motion', 'Add a subscribe button animation at the bottom at 11 seconds', (d, b) => added(d, b).length > 0 && has(added(d, b), /subscribe/i), { time: 11 }],
  ['motion', 'title ko upar neeche float karao', (d, b) => has(diff(d, b, 'c_title'), /float|wiggle|sin\(|loop|expr/i) || keys(clip(d, 'c_title')).includes('y'), { selected: ['c_title'] }],
  // the ready-made animations (or the same thing with other tools)
  ['ready', 'Make the title pop in and fade out at the end', (d) => { const c = clip(d, 'c_title'); return (/pop/i.test(c.moves?.in?.id || c.text.anim?.in) || keys(c).includes('scale')) && (/fade/i.test(c.moves?.out?.id || c.text.anim?.out) || keys(c).includes('opacity')); }, {}],
  ['ready', 'Slow zoom on every video', (d) => ['c_a', 'c_b', 'c_c'].every((id) => clip(d, id).moves?.loop?.id === 'slowZoom' || clip(d, id).kenBurns || clip(d, id).keyframes?.scale?.length > 1), {}],
  ['ready', 'Give the price a punch 2 seconds after it appears', (d) => { const c = clip(d, 'c_price'); return Math.abs((c.moves?.hit?.delay ?? -9) - 2) < 0.6 || c.keyframes?.scale?.some((k) => Math.abs(k.t - 2) < 0.7); }, {}],
  ['ready', 'price ko lagatar heartbeat jaisa animation do', (d) => { const c = clip(d, 'c_price'); return !!c.moves?.loop || c.text.anim?.loop === 'pulse' || c.keyframes?.scale?.length > 3 || !!c.expr; }, {}],
  // what is said and shown, and when. doc: another project than the advert
  ...[
    ['Add the text "Pure cotton" exactly when he says pure cotton', (d, b) => added(d, b).some((c) => /pure cotton/i.test(c.text?.content || '') && Math.abs(c.start - 6) < 0.4), {}],
    ['When does he talk about the price?', (d, b, r) => /\b9\b/.test(r), { same: true }],
    ['Zoom in slowly on the close-up of the kurta', (d) => d.clips.some((c) => { const k = c.keyframes?.scale || []; return c.kind === 'video' && k.length > 1 && Math.abs(c.start + k[0].t - 8) < 1 && c.start + k.at(-1).t < 15; }), {}],
    ['Show the text "Order now" from the moment he says order now until this clip ends', (d, b) => added(d, b).some((c) => /order now/i.test(c.text?.content || '') && Math.abs(c.start - 15) < 0.5 && Math.abs(c.start + c.duration - 20) < 0.5), { selected: ['c_talk'], time: 15 }],
    ['Which part of the file does the interview clip use?', (d, b, r) => /\b5\b/.test(r) && /\b25\b/.test(r), { same: true }],
    ['Jab wo price bolta hai tab screen par ₹700 dikhao', (d, b) => added(d, b).some((c) => /700/.test(c.text?.content || JSON.stringify(c.motion || '')) && c.start > 8.5 && c.start < 11.6), {}],
    ['What can be seen at 10 seconds?', (d, b, r) => /kurta/i.test(r), { same: true, time: 2 }],
    ['Split the interview where he starts to talk about the price', (d) => d.clips.some((c) => c.kind === 'video' && Math.abs(c.start - 9) < 0.4), {}],
    ['Let the title disappear right before he says welcome', (d) => Math.abs(clip(d, 'c_title').start + clip(d, 'c_title').duration - 1.57) < 0.35, {}],
    ['What does he say between 4 and 7 seconds?', (d, b, r) => /cotton/i.test(r), { same: true }],
  ].map(([text, good, at]) => ['sees', text, good, { ...at, doc: talk, notes: TALK_NOTES }]),
];
