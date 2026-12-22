/*
 * Ready-made scenes for product and SaaS videos: opening, feature cards, pricing, logo wall,
 * dashboard, a customer's words, and the call to action at the end.
 *
 * A scene is a composition the size of the project, made of ordinary layers, so everything in it
 * can be changed; its words (and pictures) are hooks, so each use can say something else without
 * opening it. Texts sit in boxes that shrink them to fit, so any words work, in any shape of video.
 *
 * Sizes are px of a frame 1080 high, from its middle.
 */
import { frameSize, makeClip, makeTrack } from './model.js';
import { addToLibrary } from './comps.js';
import { createHook } from './hooks.js';
import { makeMockup, mockupLayout } from './mockups.js';
import { MOTION_GRAPHICS } from './layerCatalog.js';

export const SCENE_THEMES = {
  light: { name: 'Light', bg: '#f6f7fb', card: '#ffffff', text: '#0f172a', sub: '#5b6475', line: 'rgba(15,23,42,0.08)', dark: false },
  dark: { name: 'Dark', bg: '#0b0d17', card: '#171a2b', text: '#ffffff', sub: '#a3abc2', line: 'rgba(255,255,255,0.1)', dark: true },
  color: { name: 'Colour', bg: null, card: '#ffffff', text: '#ffffff', sub: 'rgba(255,255,255,0.8)', line: 'rgba(255,255,255,0.25)', dark: true, onCard: { text: '#0f172a', sub: '#5b6475' } },
};
export const SCENE_DEFAULTS = { theme: 'light', accent: '#5b5bf6', font: 'Inter' };

export const SAAS_SCENES = [
  { id: 'hero', name: 'Product opening', about: 'Headline, a line under it and your app on a screen', duration: 5,
    content: { eyebrow: 'Introducing Acme', title: 'Ship work your whole team can see', subtitle: 'Plan, build and launch from one place.', device: 'browser' } },
  { id: 'features', name: 'Feature cards', about: 'Two to six cards with an icon, a title and a line', duration: 5,
    content: { title: 'Everything in one place', items: [{ icon: '⚡', title: 'Fast by default', text: 'Pages open before you finish the click.' }, { icon: '🔒', title: 'Private and safe', text: 'Your data stays yours, always.' }, { icon: '🤝', title: 'Made for teams', text: 'Comments, roles and history built in.' }] } },
  { id: 'pricing', name: 'Pricing', about: 'One to four plans side by side, one of them highlighted', duration: 6,
    content: { title: 'Simple pricing', plans: [{ name: 'Free', price: '$0', period: 'per month', features: ['3 projects', '1 GB of files'], button: 'Start' }, { name: 'Pro', price: '$12', period: 'per month', features: ['Unlimited projects', '100 GB of files', 'Priority help'], button: 'Try it free', highlight: true }, { name: 'Team', price: '$29', period: 'per person', features: ['Everything in Pro', 'Roles and access'], button: 'Contact us' }] } },
  { id: 'logos', name: 'Logo wall', about: 'The companies that use it, as names or logo pictures', duration: 4,
    content: { title: 'Trusted by teams everywhere', names: ['Northwind', 'Globex', 'Initech', 'Umbra', 'Hooli', 'Vandelay'] } },
  { id: 'dashboard', name: 'Dashboard', about: 'Number cards and a growing line chart', duration: 6,
    content: { title: 'See what matters', stats: [{ label: 'Revenue', value: 48250, prefix: '$', change: '+24%' }, { label: 'New users', value: 1840, change: '+12%' }, { label: 'Uptime', value: 99.9, suffix: '%', change: '+0.2%' }], chart: { title: 'Active users', values: [12, 19, 24, 38, 52, 87], labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], suffix: 'k' } } },
  { id: 'testimonial', name: 'Customer quote', about: 'What a customer says, with their name', duration: 5,
    content: { quote: 'We moved in a week and never looked back.', name: 'Priya Nair', role: 'Head of Product, Northwind' } },
  { id: 'cta', name: 'Call to action', about: 'The last words, a button that gets clicked, your address', duration: 4,
    content: { title: 'Try it today', subtitle: 'Free for 14 days. No card needed.', button: 'Get started', url: 'acme.com' } },
];
const BY_ID = new Map(SAAS_SCENES.map((s) => [s.id, s]));

const RISE = [0.16, 1, 0.3, 1];
const hex = (c) => /^#([0-9a-f]{6})$/i.exec(c || '')?.[1];
/** A colour made darker (k < 0) or lighter. */
function shade(c, k) {
  const h = hex(c);
  if (!h) return c;
  const to = k < 0 ? 0 : 255, a = Math.abs(k);
  return `#${[0, 2, 4].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - a) + to * a).toString(16).padStart(2, '0')).join('')}`;
}
/** Black or white words on a colour. */
function inkOn(c) {
  const h = hex(c);
  if (!h) return '#ffffff';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 170 ? '#0f172a' : '#ffffff';
}

/** What the builders draw with: layers over a background, each rising into its place. */
function stage(doc, scene, o) {
  const { width, height } = frameSize(doc.settings);
  const W = (1080 * width) / height, theme = SCENE_THEMES[o.theme] || SCENE_THEMES.light;
  const nested = { duration: o.duration, tracks: [], clips: [] };
  const add = (clip) => {
    const t = makeTrack('video', { name: clip.name });
    nested.tracks.unshift(t);
    clip.trackId = t.id;
    nested.clips.push(clip);
    return clip;
  };
  const at = (clip, x, y) => {
    clip.transform = { ...clip.transform, x: x / W, y: y / 1080 };
    return clip;
  };
  const rise = (clip, delay = 0, by = 50) => {
    const y = clip.transform.y;
    clip.keyframes = {
      ...clip.keyframes,
      y: [{ t: delay, v: y + by / 1080, ease: RISE }, { t: delay + 0.8, v: y, ease: 'linear' }],
      opacity: [{ t: delay, v: 0, ease: 'easeOut' }, { t: delay + 0.45, v: 1, ease: 'linear' }],
    };
    return clip;
  };
  const s = {
    W, H: 1080, theme, accent: o.accent, onCard: theme.onCard || theme, tall: W < 900,
    side: Math.min(W * 0.88, 1680), nested, add, at, rise, doc, o,
    background() {
      const fill = theme.bg || { type: 'linear', angle: 135, center: [0.5, 0.5], stops: [{ pos: 0, color: shade(o.accent, 0.12) }, { pos: 1, color: shade(o.accent, -0.35) }] };
      add(makeClip('color', { name: 'Background', duration: o.duration, fill }));
    },
    /** Words in a box w x h around (x, y). hook: its name, to change it from outside. */
    text(content, { x = 0, y = 0, w, h, size, weight = 600, color = theme.text, align = 'center', v = 'middle', delay = 0, hook, line = 1.2, by }) {
      const clip = at(makeClip('text', {
        name: hook || String(content).slice(0, 30), duration: o.duration,
        text: { content: String(content), font: o.font, weight, size, color, align, vAlign: v, box: true, boxW: Math.max(40, w), boxH: Math.max(20, h), boxFit: 'shrink', lineHeight: line, shadow: false, letterSpacing: size > 70 ? -size * 0.025 : 0 },
      }), x, y);
      add(rise(clip, delay, by));
      if (hook) createHook(nested, [], clip.id, { type: 'text', label: hook });
      return clip;
    },
    rect({ x = 0, y = 0, w, h, fill = theme.card, r = 28, delay = 0, stroke, by, name = 'Card' }) {
      return add(rise(at(makeClip('shape', {
        name, duration: o.duration, corners: { tl: r, tr: r, br: r, bl: r },
        shape: { type: 'rect', w, h, fill, stroke: stroke || '#ffffff', strokeWidth: stroke ? 2 : 0, anim: 'none' },
      }), x, y), delay, by));
    },
    graphic(type, settings, { x = 0, y = 0, scale = 1, delay = 0 }) {
      const g = MOTION_GRAPHICS.find((m) => m.id === type);
      const clip = at(makeClip('motion', { name: g.name, duration: Math.max(0.5, o.duration - delay), motion: { type, ...structuredClone(g.defaults), font: o.font, ...settings } }), x, y);
      clip.start = delay;
      clip.transform.scale = scale;
      return add(clip);
    },
    /** A headline over the rest. Returns where what follows may start. */
    heading(title, top = 0) {
      const y = -540 + (s.tall ? 150 : 110) + top;
      if (title) s.text(title, { y, w: s.side, h: 120, size: s.tall ? 64 : 76, weight: 800, hook: 'Title' });
      return title ? y + 100 : -540 + 90;
    },
  };
  return s;
}

const str = (v) => (v === undefined || v === null ? '' : String(v));

const BUILD = {
  hero(s, c) {
    const device = c.device && c.device !== 'none' ? c.device : null;
    let y = device ? -540 + (s.tall ? 190 : 84) : -150;
    if (c.eyebrow) {
      s.text(c.eyebrow, { y, w: s.side, h: 50, size: 30, weight: 700, color: s.theme.bg ? s.accent : '#ffffff', hook: 'Small line' });
      y += 40;
    }
    const th = s.tall ? 230 : device ? 120 : 200;
    s.text(c.title, { y: y + th / 2, w: s.side * (s.tall ? 1 : 0.9), h: th, size: s.tall ? 86 : device ? 84 : 110, weight: 800, delay: 0.12, hook: 'Title', line: 1.1 });
    y += th + 10;
    if (c.subtitle) {
      s.text(c.subtitle, { y: y + 38, w: s.side * (s.tall ? 0.95 : 0.7), h: s.tall ? 100 : 64, size: s.tall ? 40 : 38, weight: 500, color: s.theme.sub, delay: 0.24, hook: 'Subtitle' });
      y += s.tall ? 110 : 90;
    }
    if (!device) return;
    // the app rises from below; it may run out of the picture at the bottom
    const l = mockupLayout(device), room = 540 - y - 30;
    const size = Math.min(s.side / l.w, (room * (l.h > l.w ? 1.25 : 1.12)) / l.h);
    const { clip, hook } = makeMockup(s.doc, { device, theme: s.theme.dark ? 'dark' : 'light', url: c.url || 'yourapp.com', size, duration: s.o.duration, media: s.o.media?.[0] || null });
    const top = y + 30, mid = top + (l.h * size) / 2;
    s.at(clip, 0, mid);
    s.add(s.rise(clip, 0.36, 220));
    const screen = clip.nested.essentials.find((e) => e.id === hook);
    createHook(s.nested, [clip.id], screen.layerId, { label: 'Screen' });
  },

  features(s, c) {
    const items = c.items.slice(0, 6), n = items.length;
    const from = s.heading(c.title);
    const cols = s.tall ? 1 : n <= 3 ? n : n === 4 ? 2 : 3, rows = Math.ceil(n / cols), gap = 36;
    const cw = Math.min(560, (s.side - gap * (cols - 1)) / cols) * (s.tall ? 1.6 : 1), w = Math.min(cw, s.side);
    const room = 540 - 90 - from, h = Math.min(s.tall ? 300 : 460, (room - gap * (rows - 1)) / rows);
    const y0 = from + (room - (h * rows + gap * (rows - 1))) / 2;
    const flat = s.tall || h < 320; // a low card: the icon beside the words
    items.forEach((it, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), col = i - r * cols;
      const x = (col - (inRow - 1) / 2) * (w + gap), y = y0 + r * (h + gap) + h / 2, delay = 0.25 + i * 0.12;
      s.rect({ x, y, w, h, delay, r: 32, name: `Card ${i + 1}` });
      const pad = Math.min(44, h * 0.13), chip = Math.min(96, h * 0.3);
      const left = x - w / 2 + pad, tx = flat ? left + chip + 28 : left, tw = w - pad - (tx - (x - w / 2));
      const iy = flat ? y : y - h / 2 + pad + chip / 2;
      s.rect({ x: left + chip / 2, y: iy, w: chip, h: chip, r: chip * 0.28, fill: s.o.theme === 'dark' ? shade(s.accent, -0.55) : shade(s.accent, 0.86), delay, name: 'Icon back' });
      s.text(str(it.icon) || String(i + 1), { x: left + chip / 2, y: iy, w: chip, h: chip, size: chip * 0.5, weight: 800, color: s.accent, delay, hook: `Icon ${i + 1}` });
      const top = flat ? y - h / 2 + pad : iy + chip / 2 + 22, space = y + h / 2 - pad - top, th = Math.min(64, space * 0.42);
      s.text(it.title, { x: tx + tw / 2, y: top + th / 2, w: tw, h: th, size: 40, weight: 750, align: 'left', color: s.onCard.text, v: flat ? 'bottom' : 'middle', delay: delay + 0.05, hook: `Card ${i + 1} title` });
      if (it.text) s.text(it.text, { x: tx + tw / 2, y: top + th + 8 + (space - th - 8) / 2, w: tw, h: space - th - 8, size: 30, weight: 450, align: 'left', v: 'top', color: s.onCard.sub, line: 1.35, delay: delay + 0.1, hook: `Card ${i + 1} text` });
    });
  },

  pricing(s, c) {
    const plans = c.plans.slice(0, 4), n = plans.length;
    const from = s.heading(c.title);
    const cols = s.tall ? 1 : n, rows = Math.ceil(n / cols), gap = 36;
    const w = Math.min(s.tall ? s.side : 500, (s.side - gap * (cols - 1)) / cols);
    const room = 540 - 70 - from, h = Math.min(720, (room - gap * (rows - 1)) / rows);
    const y0 = from + (room - (h * rows + gap * (rows - 1))) / 2;
    plans.forEach((p, i) => {
      const x = s.tall ? 0 : (i - (n - 1) / 2) * (w + gap), y = y0 + (s.tall ? i * (h + gap) : 0) + h / 2, delay = 0.25 + i * 0.14;
      const hot = !!p.highlight, back = hot ? (s.theme.bg ? s.accent : '#0f172a') : s.theme.card;
      const ink = hot ? inkOn(back) : s.onCard.text, soft = hot ? (ink === '#ffffff' ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.75)') : s.onCard.sub;
      const grow = hot && !s.tall && n > 1 ? 1.05 : 1, ch = h * (hot && !s.tall ? 1 : s.tall ? 1 : 0.94);
      s.rect({ x, y, w: w * grow, h: ch, r: 36, fill: back, delay, name: `${p.name} card` });
      const pad = Math.min(48, ch * 0.09), iw = w - 2 * pad, left = x - w / 2 + pad;
      const line = (text, top, lh, o) => text && s.text(text, { x: left + iw / 2, y: top + lh / 2, w: iw, h: lh, align: 'left', delay: delay + 0.06, ...o });
      const u = (ch - 2 * pad) / 100; // the card is shared out in percent
      const top = y - ch / 2 + pad;
      line(p.name, top, 9 * u, { size: 34, weight: 700, color: hot ? soft : s.accent, hook: `Plan ${i + 1} name` });
      line(p.price, top + 10 * u, 18 * u, { size: 96, weight: 800, color: ink, hook: `Plan ${i + 1} price` });
      line(p.period, top + 28 * u, 7 * u, { size: 26, weight: 500, color: soft });
      const feats = (p.features || []).filter(Boolean).slice(0, 6);
      if (feats.length) line(feats.map((f) => `✓  ${f}`).join('\n'), top + 40 * u, (ch < 420 ? 60 : 40) * u, { size: 30, weight: 500, color: ink, v: 'top', line: 1.65, hook: `Plan ${i + 1} features` });
      if (p.button) {
        // across the bottom, or on a low card in its top corner
        const low = ch < 420, bh = low ? 60 : Math.min(76, 14 * u), bw = low ? iw * 0.48 : iw;
        const by = low ? top + bh / 2 : top + 100 * u - bh / 2, bx = low ? left + iw - bw / 2 : x, fill = hot ? '#ffffff' : s.accent;
        s.rect({ x: bx, y: by, w: bw, h: bh, r: bh / 2, fill, delay: delay + 0.08, name: 'Button' });
        s.text(p.button, { x: bx, y: by, w: bw - 30, h: bh, size: 30, weight: 700, color: inkOn(fill), delay: delay + 0.08, hook: `Plan ${i + 1} button` });
      }
    });
  },

  logos(s, c) {
    const pics = s.o.media || [], n = Math.min(12, pics.length || c.names.length);
    const cols = s.tall ? 2 : n <= 4 ? n : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols), gap = 28;
    const w = Math.min(420, (s.side - gap * (cols - 1)) / cols), h = Math.min(180, (1080 - 420) / rows - gap);
    const block = h * rows + gap * (rows - 1), y0 = -block / 2 + 60;
    if (c.title) s.text(c.title, { y: y0 - 110, w: s.side, h: 90, size: 54, weight: 700, hook: 'Title' });
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
      const x = (i - r * cols - (inRow - 1) / 2) * (w + gap), y = y0 + r * (h + gap) + h / 2, delay = 0.2 + i * 0.07;
      s.rect({ x, y, w, h, delay, r: 26, name: 'Tile' });
      if (pics[i]) {
        const box = { x: 0.5 + (x - w * 0.36) / s.W, y: 0.5 + (y - h * 0.3) / 1080, w: (w * 0.72) / s.W, h: (h * 0.6) / 1080 };
        const clip = s.add(s.rise(makeClip(pics[i].type, { name: `Logo ${i + 1}`, mediaId: pics[i].id, duration: s.o.duration, fit: 'contain', box }), delay));
        createHook(s.nested, [], clip.id, { label: `Logo ${i + 1}` });
      } else s.text(c.names[i], { x, y, w: w * 0.86, h: h * 0.5, size: s.tall ? 34 : 42, weight: 800, color: s.onCard.sub, delay, hook: `Name ${i + 1}` });
    }
  },

  dashboard(s, c) {
    const from = s.heading(c.title);
    const stats = c.stats.slice(0, 4), n = stats.length, chart = c.chart;
    const room = 540 - 60 - from;
    // stat cards are 500 wide, the chart 1040 x 660 on a card
    const row = n ? Math.min(s.side / (n * 500 + (n - 1) * 40), chart ? (room * 0.34) / 250 : (room * 0.6) / 250, 1.1) : 0;
    const sh = 250 * row;
    stats.forEach((st, i) => {
      s.graphic('stat', { label: str(st.label), value: Number(st.value) || 0, prefix: str(st.prefix), suffix: str(st.suffix), change: str(st.change), trend: '', background: s.theme.card, color: s.onCard.text, accent: s.accent },
        { x: (i - (n - 1) / 2) * 540 * row, y: chart ? from + 10 + sh / 2 : from + room / 2, scale: row, delay: 0.2 + i * 0.12 });
    });
    if (!chart) return;
    const top = n ? from + sh + 50 : from, ch = Math.min(540 - 50 - top, s.side), cw = Math.min(s.side, Math.max(ch * 1.7, n * 540 * row - 40 * row));
    s.rect({ y: top + ch / 2, w: cw, h: ch, r: 32, delay: 0.3, name: 'Chart card' });
    // as large as the card is high, and as wide as it is
    const k = Math.min((cw - 90) / 1040, (ch - 50) / 600);
    s.graphic('lineChart', {
      title: str(chart.title), values: Array.isArray(chart.values) ? chart.values.join(', ') : str(chart.values), labels: Array.isArray(chart.labels) ? chart.labels.join(', ') : str(chart.labels),
      prefix: str(chart.prefix), suffix: str(chart.suffix), width: Math.min(2400, (cw - 90) / k - 180), colors: `${s.accent}, #22c55e, #f59e0b`, textColor: s.onCard.text,
    }, { y: top + ch / 2, scale: k, delay: 0.6 });
  },

  testimonial(s, c) {
    const w = Math.min(s.side, 1300), h = s.tall ? 900 : 620;
    s.rect({ w, h, r: 44, name: 'Card' });
    const pad = 80, iw = w - 2 * pad;
    s.text('“', { x: -iw / 2 + 40, y: -h / 2 + 115, w: 120, h: 170, size: 200, weight: 800, color: s.accent, align: 'left', delay: 0.1 });
    s.text(c.quote, { y: -10, w: iw, h: h - 340, size: 66, weight: 700, align: 'left', color: s.onCard.text, line: 1.25, delay: 0.2, hook: 'Quote' });
    const y = h / 2 - 95, pic = s.o.media?.[0];
    const d = 104, left = -iw / 2;
    if (pic) {
      const clip = s.add(s.rise(makeClip(pic.type, { name: 'Photo', mediaId: pic.id, duration: s.o.duration, fit: 'cover', corners: { tl: d, tr: d, br: d, bl: d }, box: { x: 0.5 + left / s.W, y: 0.5 + (y - d / 2) / 1080, w: d / s.W, h: d / 1080 } }), 0.35));
      createHook(s.nested, [], clip.id, { label: 'Photo' });
    } else {
      s.rect({ x: left + d / 2, y, w: d, h: d, r: d / 2, fill: s.accent, delay: 0.35, name: 'Photo back' });
      s.text(str(c.name).split(/\s+/).map((p) => [...p][0]).slice(0, 2).join(''), { x: left + d / 2, y, w: d, h: d, size: 40, weight: 800, color: inkOn(s.accent), delay: 0.35, hook: 'Initials' });
    }
    const tx = left + d + 30, tw = iw - d - 30;
    s.text(c.name, { x: tx + tw / 2, y: y - 26, w: tw, h: 50, size: 38, weight: 750, align: 'left', color: s.onCard.text, delay: 0.4, hook: 'Name' });
    if (c.role) s.text(c.role, { x: tx + tw / 2, y: y + 26, w: tw, h: 42, size: 29, weight: 500, align: 'left', color: s.onCard.sub, delay: 0.45, hook: 'Role' });
  },

  cta(s, c) {
    const bw = Math.min(s.side, 460), bh = 116, by = c.subtitle ? 130 : 90;
    s.text(c.title, { y: s.tall ? -205 : -160, w: s.side, h: s.tall ? 260 : 190, size: s.tall ? 112 : 128, weight: 800, hook: 'Title', line: 1.08 });
    if (c.subtitle) s.text(c.subtitle, { y: -5, w: s.side * 0.9, h: s.tall ? 110 : 60, size: 42, weight: 500, color: s.theme.sub, delay: 0.12, hook: 'Subtitle' });
    if (c.button) {
      const fill = s.theme.bg ? s.accent : '#ffffff', click = Math.min(1.9, s.o.duration * 0.55);
      const press = [[click - 0.02, 1], [click + 0.1, 0.94], [click + 0.4, 1]];
      const button = [
        s.rect({ y: by, w: bw, h: bh, r: bh / 2, fill, delay: 0.25, name: 'Button' }),
        s.text(c.button, { y: by, w: bw - 60, h: bh, size: 46, weight: 700, color: inkOn(fill), delay: 0.25, hook: 'Button' }),
      ];
      for (const b of button) b.keyframes.scale = press.map(([t, v]) => ({ t, v, ease: 'easeOut' }));
      if (c.url) s.text(c.url, { y: by + 130, w: s.side, h: 54, size: 36, weight: 600, color: s.theme.sub, delay: 0.4, hook: 'Address' });
      // the mouse comes in and clicks it
      const m = s.graphic('cursor', { clicks: String(Math.round((click - 0.6) * 100) / 100), rippleColor: s.accent, size: 64 }, { x: bw * 0.28, y: by + 22, delay: 0.6 });
      const { x, y } = m.transform, t = click - 0.6;
      m.keyframes = { x: [{ t: 0, v: x + 0.24, ease: 'easeInOut' }, { t: t - 0.12, v: x, ease: 'linear' }], y: [{ t: 0, v: y + 0.3, ease: 'easeInOut' }, { t: t - 0.12, v: y, ease: 'linear' }] };
    } else if (c.url) s.text(c.url, { y: by, w: s.side, h: 60, size: 40, weight: 600, color: s.theme.sub, delay: 0.3, hook: 'Address' });
  },
};

/** The words of a scene: the example's where nothing is given; '' or [] leaves a part out. */
export function sceneContent(id, given = {}) {
  const base = BY_ID.get(id).content;
  return { ...structuredClone(base), ...Object.fromEntries(Object.entries(given).filter(([k, v]) => k in base || (id === 'hero' && k === 'url') ? v !== undefined && v !== null : false)) };
}

/**
 * A scene as a clip, ready to be placed; its composition joins the library.
 * opts: { theme, accent, font, duration, media: [the project's media to show], name }.
 */
export function makeScene(doc, id, content = {}, opts = {}) {
  const scene = BY_ID.get(id);
  if (!scene) return null;
  const o = { ...SCENE_DEFAULTS, duration: scene.duration, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== null)) };
  const s = stage(doc, scene, o);
  s.background();
  BUILD[id](s, sceneContent(id, content));
  const clip = makeClip('compound', { name: opts.name || scene.name, duration: o.duration, nested: s.nested });
  addToLibrary(doc, clip);
  return clip;
}

/** The scenes of a whole promo, in order. */
export const PROMO = ['hero', 'features', 'dashboard', 'testimonial', 'pricing', 'cta'];
