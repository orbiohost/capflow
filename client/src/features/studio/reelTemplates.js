/*
 * Trending reel templates (December 2026), shown on Home and in Library → Reel templates.
 *
 * Each one is an ordinary Studio project: striped placeholders for the user's clips (drop media
 * on them), styled text, stickers, overlays and a colour look, so everything stays editable in
 * the normal editor and in Advanced mode. Trending sounds are copyrighted, so instead of music
 * each template has an empty audio slot on Audio 1 ("Add your trending sound") with the cuts
 * timed to a typical beat; drop a sound, or a video whose sound you want, onto it.
 */
import { makeClip, makeTrack, newProject } from './model';
import { placeholder, text } from './templates';

const tf = (x = 0, y = 0, scale = 1, opacity = 1) => ({ x, y, scale, rotation: 0, opacity, flipH: false, flipV: false });

/**
 * Put a clip on a named layer. Clips on one track can't overlap, so text, stickers and overlays
 * that run at the same time each get a track of their own: 'main' is V1, any other name is a
 * video track created (on top of the ones before it) the first time it is used.
 */
function on(doc, layer, clip, start) {
  let track;
  if (layer === 'main') track = doc.tracks.find((t) => t.main);
  else if (layer === 'audio') track = doc.tracks.find((t) => t.type === 'audio');
  else {
    track = doc.tracks.find((t) => t.type === 'video' && t.name === layer);
    if (!track) {
      track = makeTrack('video', { name: layer });
      doc.tracks.unshift(track);
    }
  }
  clip.trackId = track.id;
  clip.start = Math.round(start * 1000) / 1000;
  doc.clips.push(clip);
  return clip;
}

/** A vertical reel with only V1 and Audio 1: the template adds the layers it needs. */
function reel(name) {
  const doc = newProject({ name, aspect: '9:16', resolution: '1080p', fps: 30 });
  doc.tracks = doc.tracks.filter((t) => t.main || t.type === 'audio');
  return doc;
}

/** Shots back to back on V1. Returns their start times and the total length. */
function shots(doc, clips, { transition, transitionDuration = 0.4 } = {}) {
  let t = 0;
  const starts = clips.map((c, i) => {
    on(doc, 'main', c, t);
    if (i > 0 && transition) c.transitionIn = { type: transition, duration: transitionDuration };
    const at = t;
    t += c.duration;
    return at;
  });
  return { starts, end: t };
}

const audioSlot = (doc, duration, name = 'Add your trending sound') => on(doc, 'audio', makeClip('placeholder', { name, duration }), 0);

const overlay = (doc, id, start, duration, { blend = 'screen', opacity = 1, layer = 'Overlay' } = {}) =>
  on(doc, layer, makeClip('overlay', { duration, overlay: id, blend, name: id, transform: tf(0, 0, 1, opacity) }), start);

const sticker = (doc, emoji, start, duration, { x = 0, y = 0, size = 160, anim = 'bounce', layer = 'Stickers' } = {}) =>
  on(doc, layer, makeClip('sticker', { duration, sticker: { type: 'emoji', value: emoji, anim, size }, transform: tf(x, y) }), start);

// on-screen text in the look these trends use: plain white with a soft shadow, or the white
// "TikTok caption" box with dark text
const PLAIN = { font: 'Inter', weight: 700, size: 60, color: '#ffffff', shadow: true };
const BOX = { font: 'Inter', weight: 700, size: 52, background: true, bgColor: '#ffffff', color: '#111111', shadow: false };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const REEL_TEMPLATES = [
  {
    id: 'reel-random-day-recap',
    name: '2026 recap: a random day in…',
    tag: '#2026recap',
    sample: 'a random day in january', sampleStyle: 'plain',
    description: 'One everyday clip per month, each labelled "a random day in January…". The year-end format everyone is posting.',
    emoji: '📅',
    colors: ['#3b2a20', '#c9814f'],
    beats: 12,
    build() {
      const doc = reel('2026 recap');
      const per = 1.25;
      const { starts, end } = shots(
        doc,
        MONTHS.map((m) => placeholder(`${m} clip`, per, { filter: 'film' })),
      );
      // overlays first: tracks made earlier sit lower, so the text stays on top
      overlay(doc, 'dust', 0, end, { opacity: 0.35 });
      MONTHS.forEach((m, i) =>
        on(doc, 'Labels', text(`a random day in ${m.toLowerCase()}`, { duration: per, transform: tf(0, 0.3) }, { ...PLAIN, weight: 600, size: 56, anim: { in: 'fade', out: 'none', inDuration: 0.15 } }), starts[i]),
      );
      on(doc, 'Title', text('my 2026', { duration: end, transform: tf(0, -0.36) }, { font: 'Playfair Display', weight: 700, italic: true, size: 72, color: '#ffffff', shadow: true, anim: { in: 'blur', out: 'fade', inDuration: 0.8 } }), 0);
      audioSlot(doc, end, 'Add your recap sound');
      return doc;
    },
  },
  {
    id: 'reel-havent-done-much',
    name: "I haven't done much this year",
    tag: '#yearinreview',
    sample: "me thinking I haven't done much this year 🙂", sampleStyle: 'box',
    description: 'Open on a slow-year claim, then prove it wrong with rapid month-by-month cuts and a "turns out I did" ending.',
    emoji: '😭',
    colors: ['#1d2340', '#6d5cff'],
    beats: 14,
    build() {
      const doc = reel("I haven't done much this year");
      const hook = placeholder('Selfie: you, unimpressed', 3);
      const months = MONTHS.map((m) => placeholder(`${m.slice(0, 3)} moment`, 0.7, { filter: 'vivid' }));
      const payoff = placeholder('Best moment of the year', 2.6, { filter: 'vivid' });
      const { starts, end } = shots(doc, [hook, ...months, payoff]);
      months[0].transitionIn = { type: 'zoomPunch', duration: 0.3 };
      on(doc, 'Text', text("me thinking I haven't done much this year 🙂", { duration: 3, transform: tf(0, -0.26) }, { ...BOX, anim: { in: 'fade', out: 'none', inDuration: 0.2 } }), 0);
      MONTHS.forEach((m, i) =>
        on(doc, 'Text', text(m.slice(0, 3).toLowerCase(), { duration: 0.7, transform: tf(0, 0.32) }, { ...PLAIN, font: 'Inter', weight: 800, size: 96, strokeWidth: 4, anim: { in: 'pop', out: 'none', inDuration: 0.12 } }), starts[i + 1]),
      );
      on(doc, 'Text', text('turns out I did 😭', { duration: 2.6, transform: tf(0, -0.26) }, { ...BOX, size: 64, anim: { in: 'pop', out: 'fade', inDuration: 0.35 } }), starts[starts.length - 1]);
      audioSlot(doc, end);
      return doc;
    },
  },
  {
    id: 'reel-tree-filming-hack',
    name: 'Christmas tree filming hack',
    tag: '#christmastreehack',
    sample: 'Merry Christmas', sampleStyle: 'script',
    description: 'Film through the branches with the lens almost touching the lights, pull back to reveal the tree. Warm glow, falling snow, a script title.',
    emoji: '🎄',
    colors: ['#14301f', '#d4553a'],
    beats: 3,
    build() {
      const doc = reel('Christmas tree reel');
      const close = placeholder('Through the branches (lens touching the lights)', 4, { filter: 'warm', kenBurns: { from: { scale: 1.35, x: 0, y: 0 }, to: { scale: 1.05, x: 0, y: 0 } } });
      const reveal = placeholder('Pull back: reveal the whole tree', 4, { filter: 'warm' });
      const cozy = placeholder('Cozy detail: mug, gifts or you', 3.5, { filter: 'warm', kenBurns: { from: { scale: 1, x: 0, y: 0 }, to: { scale: 1.15, x: 0, y: -0.02 } } });
      const { starts, end } = shots(doc, [close, reveal, cozy]);
      reveal.transitionIn = { type: 'focusPull', duration: 0.8 };
      cozy.transitionIn = { type: 'dissolve', duration: 0.6 };
      overlay(doc, 'bokeh', 0, end, { opacity: 0.45, layer: 'Glow' });
      overlay(doc, 'snow', 0, end, { blend: 'normal', opacity: 0.85, layer: 'Snow' });
      on(doc, 'Title', text('Merry Christmas', { duration: end - starts[2], transform: tf(0, -0.08) }, { font: 'Great Vibes', weight: 400, size: 150, color: '#fff6e5', shadow: true, anim: { in: 'blur', out: 'fade', inDuration: 1 } }), starts[2]);
      sticker(doc, '✨', starts[2] + 0.4, end - starts[2] - 0.4, { x: 0.3, y: -0.2, size: 110, anim: 'pulse' });
      audioSlot(doc, end, 'Add your holiday sound');
      return doc;
    },
  },
  {
    id: 'reel-nobody-cares-outfits',
    name: 'Nobody cares what you wear to…',
    tag: '#outfitcheck',
    sample: 'nobody cares what you wear to…', sampleStyle: 'box',
    description: 'An outfit montage: one look per place, each labelled under "nobody cares what you wear to…", ending on "so wear what you want".',
    emoji: '👗',
    colors: ['#3a1730', '#ff5a8a'],
    beats: 6,
    build() {
      const doc = reel('Nobody cares what you wear to…');
      const places = ['the gym', 'work', 'brunch', 'a date', 'the christmas party'];
      const looks = places.map((p) => placeholder(`Outfit: ${p}`, 2));
      const last = placeholder('Your favourite outfit', 2.6);
      const { starts, end } = shots(doc, [...looks, last], { transition: 'whipLeft', transitionDuration: 0.3 });
      const lineEnd = starts[starts.length - 1];
      on(doc, 'Hook', text('nobody cares what you wear to…', { duration: lineEnd, transform: tf(0, -0.33) }, { ...BOX, anim: { in: 'fade', out: 'fade', inDuration: 0.25 } }), 0);
      places.forEach((p, i) =>
        on(doc, 'Labels', text(p, { duration: 2, transform: tf(0, -0.24) }, { ...PLAIN, font: 'Inter', weight: 800, size: 78, color: '#FFD148', anim: { in: 'pop', out: 'none', inDuration: 0.2 } }), starts[i]),
      );
      on(doc, 'Hook', text('so wear what you want ✨', { duration: end - lineEnd, transform: tf(0, -0.3) }, { ...BOX, size: 60, anim: { in: 'pop', out: 'fade', inDuration: 0.3 } }), lineEnd);
      audioSlot(doc, end);
      return doc;
    },
  },
  {
    id: 'reel-nye-countdown',
    name: '3, 2, 1… hello 2027',
    tag: '#newyear2027',
    sample: '3, 2, 1…', sampleStyle: 'big',
    description: 'New Year’s Eve build-up, a big 3-2-1 countdown over your shot, then a flash into "Happy New Year 2027" with gold light and confetti.',
    emoji: '🎉',
    colors: ['#1a1405', '#e0a526'],
    beats: 6,
    build() {
      const doc = reel('New Year countdown');
      const build = placeholder('Build-up: getting ready, friends, the party', 3, { filter: 'vivid' });
      const count = placeholder('Countdown shot: clock, crowd or you', 3, { filter: 'vivid' });
      const midnight = placeholder('Midnight: fireworks, cheers, the hug', 4.5, { filter: 'vivid' });
      const { starts, end } = shots(doc, [build, count, midnight]);
      midnight.transitionIn = { type: 'flashWhite', duration: 0.4 };
      overlay(doc, 'lightLeak', starts[2], 4.5, { opacity: 0.7 });
      overlay(doc, 'bokeh', starts[2], 4.5, { opacity: 0.5, layer: 'Glow' });
      on(doc, 'Text', text('last night of 2026 🥂', { duration: 3, transform: tf(0, -0.3) }, { ...BOX, anim: { in: 'slideUp', out: 'fade', inDuration: 0.4 } }), 0);
      ['3', '2', '1'].forEach((n, i) =>
        on(doc, 'Text', text(n, { duration: 1, transform: tf(0, 0) }, { font: 'Anton', weight: 400, size: 420, color: '#ffffff', strokeWidth: 8, shadow: true, anim: { in: 'pop', out: 'pop', inDuration: 0.18, outDuration: 0.15 } }), starts[1] + i),
      );
      on(doc, 'Text', text('HAPPY NEW YEAR', { duration: 4.5, transform: tf(0, -0.14) }, { font: 'Bebas Neue', weight: 400, size: 150, letterSpacing: 6, color: '#ffffff', shadow: true, anim: { in: 'letters', out: 'fade', inDuration: 0.8 } }), starts[2]);
      on(doc, 'Year', text('2027', { duration: 4.1, transform: tf(0, 0.04) }, { font: 'Anton', weight: 400, size: 300, color: '#FFD148', shadow: true, anim: { in: 'pop', out: 'fade', inDuration: 0.4, loop: 'pulse' } }), starts[2] + 0.4);
      sticker(doc, '🎉', starts[2] + 0.6, 3.9, { x: -0.3, y: 0.3, size: 170 });
      sticker(doc, '🥂', starts[2] + 0.8, 3.7, { x: 0.3, y: 0.3, size: 150, layer: 'Stickers 2' });
      audioSlot(doc, end, 'Add your countdown sound');
      return doc;
    },
  },
];

/** Length of a template in seconds and how many clips it asks for (for the cards). */
export function reelStats(tpl) {
  const doc = tpl.build();
  const main = doc.tracks.find((t) => t.main);
  const slots = doc.clips.filter((c) => c.kind === 'placeholder' && c.trackId === main.id).length;
  const end = Math.max(...doc.clips.map((c) => c.start + c.duration));
  return { slots, seconds: Math.round(end) };
}
