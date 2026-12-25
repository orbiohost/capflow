/*
 * Ready-made scenes for product and SaaS videos: opening, feature cards, pricing, logo wall,
 * dashboard, a customer's words, and the call to action at the end. And for shops: price tag, offer,
 * product cards, before and after, a festival greeting and a contact card.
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
  festive: { name: 'Festive', bg: '#5a0c17', bg2: '#8f1d1d', card: '#fff6e2', text: '#ffe9b8', sub: '#f3c877', line: 'rgba(245,197,66,0.35)', dark: true, onCard: { text: '#5a0c17', sub: '#8a4b2a' } },
  luxury: { name: 'Luxury', bg: '#0f0e0d', bg2: '#26201a', card: '#1c1916', text: '#f5f1ea', sub: '#b9ab95', line: 'rgba(200,169,106,0.35)', dark: true },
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
  // for shops. overlay: only the thing itself, to lie on top of a clip
  { id: 'product', name: 'Product card', about: 'Photo, name, one line and the price, with the old price crossed out', duration: 4, shop: true,
    content: { name: 'Blue cotton kurta', text: 'Soft, light, made for summer', price: '₹899', was: '₹1,299', badge: '30% OFF', button: '' } },
  { id: 'products', name: 'Product list', about: 'Two to six products with photo, name and price', duration: 5, shop: true,
    content: { title: 'New this week', items: [{ name: 'Blue kurta', price: '₹899', was: '₹1,299' }, { name: 'Silk dupatta', price: '₹499', was: '' }, { name: 'Juttis', price: '₹749', was: '₹999' }, { name: 'Jhumkas', price: '₹299', was: '' }] } },
  { id: 'price', name: 'Price tag', about: 'A price that pops in over a clip, with the old price crossed out', duration: 3, shop: true, overlay: true,
    content: { label: 'Blue kurta', price: '₹899', was: '₹1,299' } },
  { id: 'badge', name: 'Offer badge', about: 'A round badge in the corner, over a clip', duration: 3, shop: true, overlay: true,
    content: { top: '30%', bottom: 'OFF' } },
  { id: 'offer', name: 'Big offer', about: 'The offer in very large type, with its end date', duration: 3.5, shop: true,
    content: { small: 'This week only', big: '30% OFF', text: 'On all cotton kurtas', until: 'Until 15 January' } },
  { id: 'compare', name: 'Before and after', about: 'Two pictures or clips side by side', duration: 4, shop: true,
    content: { before: 'Before', after: 'After', title: '' } },
  { id: 'greeting', name: 'Festival greeting', about: 'A greeting with turning ornaments and sparkles', duration: 3.5, shop: true,
    content: { small: 'Wishing you a', title: 'Happy Diwali', from: 'Sharma Sarees' } },
  { id: 'number', name: 'Big number', about: 'One number that counts up, with a few words', duration: 3, shop: true,
    content: { value: 500, prefix: '', suffix: '+', label: 'happy customers' } },
  { id: 'contact', name: 'Shop contact', about: 'What to do now, shop name, phone, address and logo', duration: 4, shop: true,
    content: { title: 'Order now', name: 'Sharma Sarees', phone: '98765 43210', whatsapp: '', address: 'MG Road, Jaipur', url: '', text: '' } },
];
const BY_ID = new Map(SAAS_SCENES.map((s) => [s.id, s]));

const RISE = [0.16, 1, 0.3, 1];
/** A little past its size, then back. */
const POP = [0.34, 1.56, 0.64, 1];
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

/** The accent as ink on a white card: made darker until it can be read. */
function contrast(c) {
  const h = hex(c);
  if (!h) return c;
  const light = (x) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex(x).slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114; };
  let out = c;
  for (let i = 0; i < 8 && light(out) > 125; i++) out = shade(out, -0.18);
  return out;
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
      const fill = (theme.bg2 && { type: 'radial', angle: 0, center: [0.5, 0.42], stops: [{ pos: 0, color: theme.bg2 }, { pos: 1, color: theme.bg }] }) || theme.bg || { type: 'linear', angle: 135, center: [0.5, 0.5], stops: [{ pos: 0, color: shade(o.accent, 0.12) }, { pos: 1, color: shade(o.accent, -0.35) }] };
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
    /** Bigger than life for a moment, then its own size: prices and badges. */
    pop(clip, delay = 0) {
      const { y: _y, ...rest } = clip.keyframes || {};
      clip.keyframes = {
        ...rest,
        scale: [{ t: delay, v: 0.3, ease: POP }, { t: delay + 0.45, v: 1, ease: 'linear' }],
        opacity: [{ t: delay, v: 0, ease: 'easeOut' }, { t: delay + 0.15, v: 1, ease: 'linear' }],
      };
      return clip;
    },
    /** A picture or clip of the project filling (or inside) a box, slowly growing; without one, a drop area. */
    picture(media, { x = 0, y = 0, w, h, r = 28, delay = 0, fit = 'cover', hook = 'Picture', grow = 1.06 }) {
      const kind = media ? media.type : 'placeholder';
      const long = kind === 'video' && media.duration > 0 ? Math.min(media.duration, o.duration) : o.duration;
      const clip = makeClip(kind, {
        name: hook, duration: long, fit, ...(media ? { mediaId: media.id, in: media.from || 0 } : {}), corners: { tl: r, tr: r, br: r, bl: r },
        box: { x: 0.5 + (x - w / 2) / W, y: 0.5 + (y - h / 2) / 1080, w: w / W, h: h / 1080 },
      });
      clip.audio = { ...clip.audio, volume: 0 };
      if (grow !== 1 && r === 0) clip.keyframes.scale = [{ t: 0, v: 1, ease: 'linear' }, { t: o.duration, v: grow, ease: 'linear' }];
      if (delay !== null) rise(clip, delay);
      add(clip);
      createHook(nested, [], clip.id, { label: hook });
      return clip;
    },
    /**
     * A product's photo on its panel. A photo lies on white, whole: a shop's photo must not lose its
     * edges. A cutout (media.cut) stands on a light tint of the accent with a shadow under it, and one
     * that was cut off at the bottom of its photo (media.stands) at the bottom of the panel. badge: one
     * lies on the top right corner, so the thing is smaller and lower.
     */
    panel(media, { x, y, w, h, r, delay, hook, fit = 'contain', badge: under = false }) {
      const cut = !!media?.cut && media.width > 0 && media.height > 0;
      const tint = { type: 'radial', angle: 0, center: [0.5, 0.42], stops: [{ pos: 0, color: tinted(o.accent, 0.05) }, { pos: 1, color: tinted(o.accent, 0.3) }] };
      s.rect({ x, y, w, h, r, fill: cut ? tint : '#ffffff', delay, name: 'Photo back' });
      if (!cut) return s.picture(media, { x, y, w, h, r, delay, fit, hook });
      const k = Math.min((w * (under ? 0.7 : 0.84)) / media.width, (h * (under ? 0.74 : media.stands ? 0.92 : 0.8)) / media.height);
      const pw = media.width * k, ph = media.height * k, py = media.stands ? y + h / 2 - ph / 2 : y + h * (under ? 0.05 : -0.02);
      if (!media.stands) {
        // a round one pressed flat: a gradient is always round, also in a flat shape
        const sw = pw * 0.96, sh = Math.min(h * 0.08, pw * 0.14);
        const flat = at(makeClip('shape', {
          name: 'Shadow', duration: o.duration,
          shape: { type: 'circle', w: sw, h: sw, fill: { type: 'radial', angle: 0, center: [0.5, 0.5], stops: [{ pos: 0, color: 'rgba(15,23,42,0.34)' }, { pos: 0.7, color: 'rgba(15,23,42,0)' }] }, stroke: '#ffffff', strokeWidth: 0, anim: 'none' }, // (0.7: a gradient reaches the corners)
        }), x, py + ph / 2);
        flat.transform.scaleY = sh / sw;
        add(rise(flat, delay));
      }
      return s.picture(media, { x, y: py, w: pw, h: ph, r: 0, grow: 1, delay, fit: 'contain', hook });
    },
    /** A price, large, and the old one beside or under it with a line through. Returns its width. */
    price(now, was, { x = 0, y = 0, size, color, soft, delay = 0, align = 'center', pop = true }) {
      const wide = (t, z) => [...str(t)].length * z * 0.62;
      const small = size * 0.52, gap = was ? size * 0.28 : 0;
      const nw = wide(now, size), ww = was ? wide(was, small) : 0, all = nw + gap + ww;
      const left = align === 'left' ? x : x - all / 2;
      // (the box is wider than the guess: a price that is a little wider would break into two lines)
      const main = s.text(now, { x: left + nw / 2, y, w: nw * 1.12 + 20, h: size * 1.3, size, weight: 900, color, delay, hook: s.hookName('Price') });
      if (pop) s.pop(main, delay);
      if (was) {
        const wx = left + nw + gap + ww / 2, wy = y + size * 0.12;
        s.text(was, { x: wx, y: wy, w: ww * 1.12 + 14, h: small * 1.3, size: small, weight: 600, color: soft, delay: delay + 0.1, hook: s.hookName('Old price') });
        const line = s.rect({ x: wx, y: wy, w: ww + 8, h: Math.max(4, small * 0.09), r: 2, fill: s.accentOn, delay: delay + 0.35, name: 'Line through', by: 0 });
        line.transform.rotation = -6;
      }
      return all;
    },
    /** "Price", then "Price 2": hooks keep names of their own. */
    hookName(name) {
      const n = nested.essentials?.filter((e) => e.label === name || e.label.startsWith(`${name} `)).length || 0;
      return n ? `${name} ${n + 1}` : name;
    },
    /** The accent where it can be seen: on a background of the accent, white. */
    accentOn: theme.bg ? o.accent : '#ffffff',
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

/** White with a little of a colour in it. */
const tinted = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(255 + (parseInt(hex.slice(i, i + 2), 16) - 255) * k).toString(16).padStart(2, '0')).join('')}`;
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

// ---- shops ---

Object.assign(BUILD, {
  product(s, c) {
    const pic = s.o.media?.[0] || null, tall = s.W < 1250;
    const w = s.side, h = tall ? Math.min(920, 1080 - 120) : 820;
    const ph = tall ? h * 0.6 : h, pw = tall ? w : Math.min(h * 1.05, w * 0.5);
    s.rect({ w, h, r: 44, name: 'Card' });
    const px = tall ? 0 : -w / 2 + pw / 2, py = tall ? -h / 2 + ph / 2 : 0;
    s.panel(pic, { x: px, y: py, w: pw - 28, h: ph - 28, r: 32, delay: 0.05, fit: pic?.whole === false ? 'cover' : 'contain', hook: 'Photo', badge: !!c.badge });
    const left = tall ? -w / 2 + 48 : px + pw / 2 + 50, iw = tall ? w - 96 : w / 2 - left - 40, cx = left + iw / 2;
    const top = tall ? -h / 2 + ph + 6 : -h * 0.3, room = tall ? h - ph - 30 : h * 0.6;
    const side = tall ? 'center' : 'left', lines = [c.name && 0.34, c.text && 0.2, c.price && 0.46].filter(Boolean), k = room / Math.max(0.8, lines.reduce((a, b) => a + b, 0));
    let y = top;
    if (c.name) { const lh = 0.34 * k; s.text(c.name, { x: cx, y: y + lh / 2, w: iw, h: lh, size: tall ? 62 : 84, weight: 800, align: side, color: s.onCard.text, delay: 0.2, line: 1.05, hook: 'Name' }); y += lh; }
    if (c.text) { const lh = 0.2 * k; s.text(c.text, { x: cx, y: y + lh / 2, w: iw, h: lh * 0.8, size: 36, weight: 500, align: side, color: s.onCard.sub, delay: 0.3, hook: 'Line' }); y += lh; }
    if (c.price) {
      const lh = 0.46 * k, most = iw / (([...str(c.price)].length + (c.was ? 0.45 + [...str(c.was)].length * 0.52 : 0)) * 0.62 || 1);
      const size = Math.min(tall ? 118 : 150, lh * 0.72, most);
      s.price(c.price, c.was, { x: tall ? 0 : left, y: y + lh / 2, size, align: side, color: s.theme.onCard || s.o.theme === 'light' ? s.priceInk : s.accent, soft: s.onCard.sub, delay: 0.45 });
    }
    if (c.badge) badge(s, String(c.badge), { x: px + pw / 2 - 105, y: py - ph / 2 + 105, d: 190, delay: 0.7 });
  },

  products(s, c) {
    const items = c.items.slice(0, 6), n = items.length, pics = s.o.media || [];
    const from = s.heading(c.title);
    const cols = s.W < 1250 ? (n <= 2 ? 1 : 2) : n <= 3 ? n : n === 4 ? 4 : 3, rows = Math.ceil(n / cols), gap = 26;
    const w = Math.min(s.W < 1250 ? s.side : 520, (s.side - gap * (cols - 1)) / cols);
    const room = 540 - 80 - from, h = Math.min(620, (room - gap * (rows - 1)) / rows);
    const y0 = from + (room - (h * rows + gap * (rows - 1))) / 2;
    items.forEach((it, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols);
      const x = (i - r * cols - (inRow - 1) / 2) * (w + gap), y = y0 + r * (h + gap) + h / 2, delay = 0.2 + i * 0.13;
      s.rect({ x, y, w, h, r: 30, delay, name: `Card ${i + 1}` });
      const ph = h * 0.62, th = h - ph;
      s.panel(pics[i] || null, { x, y: y - h / 2 + ph / 2, w: w - 18, h: ph - 18, r: 22, delay, hook: `Photo ${i + 1}` });
      s.text(it.name, { x, y: y - h / 2 + ph + th * 0.24, w: w - 36, h: th * 0.36, size: 38, weight: 700, color: s.onCard.text, delay: delay + 0.06, hook: `Name ${i + 1}` });
      if (it.price) {
        const most = (w - 36) / (([...str(it.price)].length + (it.was ? 0.45 + [...str(it.was)].length * 0.52 : 0)) * 0.62 || 1);
        s.price(it.price, it.was, { x, y: y - h / 2 + ph + th * 0.68, size: Math.min(68, th * 0.42, most), color: s.priceInk, soft: s.onCard.sub, delay: delay + 0.12 });
      }
    });
  },

  price(s, c) {
    const size = 104, count = [...str(c.price)].length + (c.was ? 0.45 + [...str(c.was)].length * 0.52 : 0);
    const fit = Math.min(size, (s.side - 110) / (count * 0.62 || 1));
    const w = Math.min(s.side, Math.max(count * fit * 0.62 + 100, 360)), h = c.label ? 232 : 170;
    // the lower third, above the buttons of the apps
    const y = s.o.at?.y ?? (s.tall ? 175 : 300), x = s.o.at?.x ?? (s.W > 1250 ? -s.W / 2 + w / 2 + 110 : 0);
    const back = s.accent, ink = inkOn(back);
    s.pop(s.rect({ x, y, w, h, r: 36, fill: back, name: 'Tag', by: 0 }));
    if (c.label) s.text(c.label, { x, y: y - h / 2 + 50, w: w - 60, h: 50, size: 36, weight: 700, color: ink, delay: 0.15, hook: 'Label' });
    s.accentOn = ink;
    s.price(c.price, c.was, { x, y: c.label ? y + 32 : y, size: fit, color: ink, soft: ink === '#ffffff' ? 'rgba(255,255,255,0.8)' : 'rgba(15,23,42,0.7)', delay: 0.2 });
  },

  badge(s, c) {
    const d = s.tall ? 230 : 250;
    badge(s, [c.top, c.bottom].filter(Boolean).join('\n'), { x: s.o.at?.x ?? s.W / 2 - d / 2 - (s.tall ? 60 : 90), y: s.o.at?.y ?? -540 + d / 2 + (s.tall ? 130 : 80), d, delay: 0 });
  },

  offer(s, c) {
    rays(s);
    const y = -40;
    if (c.small) s.text(c.small, { y: y - 235, w: s.side, h: 80, size: 54, weight: 700, color: s.theme.sub, hook: 'Small line' });
    s.pop(s.text(c.big, { y, w: s.side, h: 340, size: 300, weight: 900, color: s.theme.text, delay: 0.12, line: 0.98, hook: 'Offer' }), 0.12);
    if (c.text) s.text(c.text, { y: y + 235, w: s.side * 0.94, h: 110, size: 54, weight: 700, delay: 0.35, hook: 'Text' });
    if (c.until) {
      const w = Math.min(s.side, Math.max(320, [...str(c.until)].length * 24 + 90));
      s.rect({ y: y + 350, w, h: 78, r: 39, fill: s.theme.bg ? s.accent : '#ffffff', delay: 0.5, name: 'Date back' });
      s.text(c.until, { y: y + 350, w: w - 40, h: 70, size: 38, weight: 800, color: inkOn(s.theme.bg ? s.accent : '#ffffff'), delay: 0.5, hook: 'End date' });
    }
  },

  compare(s, c) {
    const [a, b] = s.o.media || [], across = s.W >= 1000, gap = 10;
    const w = across ? (s.W - gap) / 2 : s.W, h = across ? 1080 : (1080 - gap) / 2;
    [[a, c.before, -1, 'Before'], [b, c.after, 1, 'After']].forEach(([media, label, side, hook], i) => {
      const x = across ? side * (w + gap) / 2 : 0, y = across ? 0 : side * (h + gap) / 2;
      s.picture(media || null, { x, y, w, h, r: 0, delay: null, grow: 1, hook: `${hook} picture` }).keyframes = {
        [across ? 'x' : 'y']: [{ t: i * 0.35, v: side * 0.5, ease: RISE }, { t: i * 0.35 + 0.7, v: 0, ease: 'linear' }],
        opacity: [{ t: i * 0.35, v: 0, ease: 'easeOut' }, { t: i * 0.35 + 0.25, v: 1, ease: 'linear' }],
      };
      if (!label) return;
      const lw = Math.max(210, [...str(label)].length * 32 + 80), ly = y + h / 2 - (across ? 230 : 90);
      s.rect({ x, y: ly, w: lw, h: 84, r: 42, fill: i ? s.accent : 'rgba(0,0,0,0.72)', delay: 0.5 + i * 0.35, name: `${hook} back` });
      s.text(label, { x, y: ly, w: lw - 30, h: 76, size: 44, weight: 800, color: i ? inkOn(s.accent) : '#ffffff', delay: 0.5 + i * 0.35, hook });
    });
    if (c.title) {
      s.text(c.title, { y: -540 + 190, w: s.side, h: 130, size: 72, weight: 800, color: '#ffffff', hook: 'Title' }).text.shadow = true;
    }
  },

  greeting(s, c) {
    // two rings of petals that turn against each other, and lamps' light
    for (const [n, r, turn, petal] of [[16, 400, 14, 120], [10, 270, -20, 92]]) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, clip = makeClip('shape', { name: 'Petal', duration: s.o.duration, shape: { type: 'circle', w: petal * 0.42, h: petal, fill: s.accent, stroke: '#ffffff', strokeWidth: 0, anim: 'none' } });
        const spot = (t) => a + ((turn * Math.PI) / 180) * (t / s.o.duration) * 1.4;
        clip.transform = { ...clip.transform, opacity: 0.2 };
        const steps = [0, 1, 2, 3, 4].map((k) => (k / 4) * s.o.duration);
        clip.keyframes = {
          x: steps.map((t) => ({ t, v: (Math.sin(spot(t)) * r) / s.W, ease: 'linear' })),
          y: steps.map((t) => ({ t, v: (-Math.cos(spot(t)) * r) / 1080, ease: 'linear' })),
          rotation: steps.map((t) => ({ t, v: (spot(t) * 180) / Math.PI, ease: 'linear' })),
          opacity: [{ t: 0, v: 0, ease: 'easeOut' }, { t: 0.5 + i * 0.03, v: 0.22, ease: 'linear' }],
        };
        s.add(clip);
      }
    }
    if (c.small) s.text(c.small, { y: -165, w: s.side, h: 70, size: 48, weight: 500, color: s.theme.sub, hook: 'Small line' });
    s.text(c.title, { y: 0, w: s.side, h: 250, size: 170, weight: 800, delay: 0.15, line: 1.02, hook: 'Greeting' });
    if (c.from) s.text(c.from, { y: 175, w: s.side, h: 70, size: 50, weight: 600, color: s.theme.sub, delay: 0.4, hook: 'From' });
  },

  number(s, c) {
    s.graphic('counter', { from: 0, to: Number(c.value) || 0, prefix: str(c.prefix), suffix: str(c.suffix), color: s.theme.bg ? s.accent : s.theme.text }, { y: -40, scale: s.tall ? 0.9 : 1.2 });
    if (c.label) s.text(c.label, { y: 160, w: s.side, h: 150, size: 62, weight: 700, delay: 0.3, hook: 'Label' });
  },

  contact(s, c) {
    const logo = s.o.media?.[0], lines = [c.phone && ['Phone', `☎  ${c.phone}`], c.whatsapp && c.whatsapp !== c.phone && ['WhatsApp', `WhatsApp  ${c.whatsapp}`], c.address && ['Address', c.address], c.url && ['Address on the web', c.url]].filter(Boolean);
    const lh = 78, block = (logo ? 200 : 0) + (c.name ? 100 : 0) + 190 + (c.text ? 80 : 0) + (lines.length ? 40 + lines.length * lh : 0);
    let y = -block / 2 - (s.tall ? 40 : 0);
    if (logo) {
      const lw = Math.min(300, s.side * 0.5);
      s.rect({ y: y + 85, w: lw, h: 170, r: 30, fill: '#ffffff', name: 'Logo back' });
      s.picture(logo, { y: y + 85, w: lw - 40, h: 134, r: 0, grow: 1, fit: 'contain', delay: 0, hook: 'Logo' });
      y += 200;
    }
    if (c.name) { s.text(c.name, { y: y + 45, w: s.side, h: 84, size: 62, weight: 800, delay: 0.08, hook: 'Shop name' }); y += 100; }
    if (c.title) {
      const fill = s.theme.bg ? s.accent : '#ffffff', bw = Math.min(s.side, Math.max(420, [...str(c.title)].length * 44 + 120));
      const beat = [[1.1, 1], [1.25, 1.06], [1.5, 1], [2.3, 1], [2.45, 1.06], [2.7, 1]].filter(([t]) => t < s.o.duration);
      const button = [
        s.rect({ y: y + 85, w: bw, h: 136, r: 68, fill, delay: 0.2, name: 'Button' }),
        s.text(c.title, { y: y + 85, w: bw - 70, h: 120, size: 68, weight: 900, color: inkOn(fill), delay: 0.2, hook: 'Button' }),
      ];
      for (const b of button) b.keyframes.scale = beat.map(([t, v]) => ({ t, v, ease: 'easeInOut' }));
    }
    y += 190;
    if (c.text) { s.text(c.text, { y: y + 30, w: s.side * 0.94, h: 66, size: 40, weight: 500, color: s.theme.sub, delay: 0.3, hook: 'Text' }); y += 80; }
    y += 20;
    lines.forEach(([hook, line], i) => {
      s.text(line, { y: y + lh / 2, w: s.side * 0.94, h: lh - 8, size: 50, weight: 700, delay: 0.4 + i * 0.1, hook });
      y += lh;
    });
  },
});

/** A round badge with a toothed edge, a little askew. */
function badge(s, words, { x, y, d, delay }) {
  const back = s.o.theme === 'color' ? '#ffd400' : s.accent, ink = inkOn(back);
  const star = s.add(s.at(makeClip('shape', { name: 'Badge', duration: s.o.duration, shape: { type: 'burst', w: d * 1.12, h: d * 1.12, fill: back, stroke: '#ffffff', strokeWidth: 0, anim: 'none' } }), x, y));
  s.pop(star, delay);
  star.keyframes.rotation = [{ t: delay, v: -30, ease: 'easeOut' }, { t: delay + 0.5, v: -8, ease: 'linear' }, { t: s.o.duration, v: 6, ease: 'linear' }];
  const text = s.text(words.replace(/\s+(?=\S+$)/, '\n'), { x, y, w: d * 0.7, h: d * 0.62, size: d * 0.29, weight: 900, color: ink, line: 0.98, delay, hook: s.hookName('Badge') });
  s.pop(text, delay + 0.05);
  text.transform.rotation = -8;
}

/** Slow rays of light behind a big offer. */
function rays(s) {
  for (let i = 0; i < 8; i++) {
    const clip = makeClip('shape', { name: 'Ray', duration: s.o.duration, shape: { type: 'rect', w: 90, h: 2600, fill: 'rgba(255,255,255,0.07)', stroke: '#ffffff', strokeWidth: 0, anim: 'none' } });
    clip.keyframes = { rotation: [{ t: 0, v: i * 22.5, ease: 'linear' }, { t: s.o.duration, v: i * 22.5 + 14, ease: 'linear' }] };
    s.add(clip);
  }
}

/** The words of a scene: the example's where nothing is given; '' or [] leaves a part out. */
export function sceneContent(id, given = {}) {
  const base = BY_ID.get(id).content;
  return { ...structuredClone(base), ...Object.fromEntries(Object.entries(given).filter(([k, v]) => k in base || (id === 'hero' && k === 'url') ? v !== undefined && v !== null : false)) };
}

/**
 * A scene as a clip, ready to be placed; its composition joins the library.
 * opts: { theme, accent, font, duration, media: [the project's media to show], name, at: { x, y } (px, for the
 * ones that lie on a clip) }.
 */
export function makeScene(doc, id, content = {}, opts = {}) {
  const scene = BY_ID.get(id);
  if (!scene) return null;
  const o = { ...SCENE_DEFAULTS, duration: scene.duration, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== null)) };
  const s = stage(doc, scene, o);
  s.priceInk = s.o.theme === 'luxury' || s.o.theme === 'dark' ? s.accent : s.o.theme === 'festive' ? '#b3122b' : contrast(s.accent);
  if (!scene.overlay) s.background();
  BUILD[id](s, sceneContent(id, content));
  const clip = makeClip('compound', { name: opts.name || scene.name, duration: o.duration, nested: s.nested });
  addToLibrary(doc, clip);
  return clip;
}

/** The scenes of a whole promo, in order. */
export const PROMO = ['hero', 'features', 'dashboard', 'testimonial', 'pricing', 'cta'];
