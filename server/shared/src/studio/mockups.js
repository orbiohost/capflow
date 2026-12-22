/*
 * Device and browser mockups: where the screen is on each one, and the pre-comp a mockup is.
 *
 * A mockup is a composition the size of the device, with three layers: the device (motion graphic
 * 'device', engine/saasKit.js), its screen (a placeholder, or a picture or video) and what lies over
 * the screen (the phone's camera, a reflection). The screen is a media hook, so it is filled from
 * outside: drop a recording on the mockup, or replace_media / set_hook over MCP.
 *
 * Sizes are px of a frame 1080 high, around the mockup's middle; `size` scales all of them.
 */
import { frameSize, makeClip, makeTrack } from './model.js';
import { addToLibrary, compBox, fitFrame } from './comps.js';
import { createHook } from './hooks.js';

export const DEVICES = [
  ['browser', 'Browser window'], ['laptop', 'Laptop'], ['phone', 'Phone'], ['tablet', 'Tablet'], ['desktop', 'Desktop screen'], ['window', 'Plain window'],
];
// w, h: the screen; top/side/bottom: what the device adds around it; r: the screen's corners
const SPECS = {
  browser: { w: 1280, h: 760, top: 58, side: 0, bottom: 0, outer: 20, r: [0, 0, 20, 20] },
  laptop: { w: 1200, h: 750, top: 24, side: 24, bottom: 24, outer: 34, r: [14, 14, 6, 6], base: 34, lip: 110 },
  phone: { w: 400, h: 866, top: 15, side: 15, bottom: 15, outer: 72, r: [58, 58, 58, 58] },
  tablet: { w: 1060, h: 795, top: 30, side: 30, bottom: 30, outer: 56, r: [28, 28, 28, 28] },
  desktop: { w: 1280, h: 720, top: 22, side: 22, bottom: 22, outer: 26, r: [8, 8, 8, 8], stand: 150 },
  window: { w: 1280, h: 760, top: 0, side: 0, bottom: 0, outer: 20, r: [20, 20, 20, 20] },
};

/** { w, h: all of it, body: { x, y, w, h, r }, screen: { x, y, w, h, r: [tl, tr, br, bl] } }, x / y = middles. */
export function mockupLayout(device, size = 1) {
  const s = SPECS[device] || SPECS.browser, k = size;
  const bw = s.w + 2 * s.side, bh = s.h + s.top + s.bottom;
  const under = (s.base || 0) + (s.stand || 0);
  const h = bh + under, w = bw + 2 * (s.lip || 0);
  const by = -h / 2 + bh / 2;
  return {
    w: w * k, h: h * k,
    body: { x: 0, y: by * k, w: bw * k, h: bh * k, r: s.outer * k },
    screen: { x: 0, y: (-h / 2 + s.top + s.h / 2) * k, w: s.w * k, h: s.h * k, r: s.r.map((v) => v * k) },
    base: (s.base || 0) * k, stand: (s.stand || 0) * k, lip: (s.lip || 0) * k, top: s.top * k,
  };
}

const PAD = 60; // room for the shadow

/** The size that shows a whole mockup in the frame with some air around it. */
export function mockupFit(doc, device, share = 0.82) {
  const { width, height } = frameSize(doc.settings);
  const W = (1080 * width) / height, l = mockupLayout(device);
  return Math.min(((W - 2 * PAD) * Math.min(1, share + 0.06)) / l.w, ((1080 - 2 * PAD) * Math.min(1, share + 0.1)) / l.h);
}

/**
 * A mockup clip, ready to be placed. opts: { device, theme, url, title, size, duration, media, name, glare }.
 * media: the project's media to show, or none (a placeholder). Adds its composition to the library.
 */
export function makeMockup(doc, { device = 'browser', theme = 'light', url = 'yourapp.com', size, duration = 6, media = null, name, glare = false } = {}) {
  const { width, height } = frameSize(doc.settings);
  const W = (1080 * width) / height;
  const k = size || mockupFit(doc, device);
  const l = mockupLayout(device, k);
  const label = name || DEVICES.find(([id]) => id === device)?.[1] || 'Mockup';
  const look = { type: 'device', device, theme, url, size: Math.round(k * 1e4) / 1e4, glare };
  const tracks = [], clips = [];
  const layer = (clip) => {
    const t = makeTrack('video', { name: clip.name });
    tracks.unshift(t);
    clip.trackId = t.id;
    clip.start = 0;
    clips.push(clip);
    return clip;
  };
  layer(makeClip('motion', { name: 'Device', duration, motion: { ...look, part: 'back' } }));
  const { screen } = l;
  const kind = media && ['video', 'image', 'gif'].includes(media.type) ? media.type : 'placeholder';
  const shown = layer(makeClip(kind, {
    name: 'Screen', duration, fit: 'cover', ...(kind === 'placeholder' ? {} : { mediaId: media.id }),
    ...(kind === 'video' && media.duration > 0 && media.duration < duration ? { duration: media.duration } : {}),
    box: { x: 0.5 + (screen.x - screen.w / 2) / W, y: 0.5 + (screen.y - screen.h / 2) / 1080, w: screen.w / W, h: screen.h / 1080 },
    corners: Object.fromEntries(['tl', 'tr', 'br', 'bl'].map((c, i) => [c, Math.round(screen.r[i] * 10) / 10])),
  }));
  if (device === 'phone' || glare) layer(makeClip('motion', { name: 'Front', duration, motion: { ...look, part: 'front' } }));
  const px = height / 1080, pad = PAD * Math.min(1, k * 1.2);
  const ref = { w: width, h: height };
  const frame = fitFrame({ x: width / 2 - (l.w / 2 + pad) * px, y: height / 2 - (l.h / 2 + pad) * px, w: (l.w + 2 * pad) * px, h: (l.h + 2 * pad) * px }, ref);
  const nested = { duration, tracks, clips, ...(frame ? { frame, ref } : {}) };
  const hook = createHook(nested, [], shown.id, { label: 'Screen' });
  const clip = makeClip('compound', { name: label, duration, nested, box: compBox(nested) });
  addToLibrary(doc, clip);
  return { clip, hook };
}
