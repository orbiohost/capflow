/*
 * The Social library: subscribe, follow, like, profiles, messages and calls to action. Same contract as
 * the graphics in motion.js, which lists them (six older ones live there). All vectors with neutral
 * icons, never the logo of a platform. `sub` is the group in the Social tab.
 */
import { roundRect } from './draw';
import { backOut, clamp01, eio, elasticOut, eo3, font, label, lerp, noShadow, partialLine, pill, shadow, win } from './motionKit';
import { photoOf } from './photo';
import { qrOf } from './qr';

export const SOCIAL_GROUPS = [['subscribe', 'Subscribe'], ['follow', 'Follow'], ['like', 'Like, comment, share'], ['profile', 'Profile'], ['messages', 'Messages'], ['actions', 'Actions']];

// ---- pieces ------------------------------------------------------------------------------------

const TAU = Math.PI * 2;
const rows = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const circle = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, TAU); };
const pen = (ctx, color, w) => { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = 'round'; };
/** Runs fn with the canvas moved and scaled there, and puts it back. */
const at = (ctx, x, y, k, fn, turn = 0) => { ctx.save(); ctx.translate(x, y); if (turn) ctx.rotate(turn); ctx.scale(k || 0.0001, k || 0.0001); fn(); ctx.restore(); };
const faded = (ctx, a, fn) => { const was = ctx.globalAlpha; ctx.globalAlpha = was * clamp01(a); fn(); ctx.globalAlpha = was; };
const press = (T, t) => 1 - 0.08 * Math.sin(Math.PI * win(T, t - 0.1, t + 0.14));
/** In and out of the whole graphic: 0 = away, 1 = there. */
const there = (T, D, len = 0.5) => backOut(win(T, 0, len), 1.2) * (1 - eio(win(T, D - 0.4, D)));

/** Text that gets smaller instead of leaving its place. Returns its width. */
function fit(ctx, p, text, x, y, max, weight, px, color, align = 'left') {
  const s = String(text ?? '');
  ctx.font = font(p, weight, px);
  const w = ctx.measureText(s).width;
  return label(ctx, s, x, y, w > max ? font(p, weight, Math.max(px * 0.45, (px * max) / w)) : ctx.font, color, align);
}
/** Text in up to `most` lines, centred on y. */
function lines(ctx, p, text, x, y, max, weight, px, color, most = 2, align = 'left') {
  ctx.font = font(p, weight, px);
  const out = [''];
  for (const w of String(text ?? '').split(/\s+/)) {
    const next = out.at(-1) ? `${out.at(-1)} ${w}` : w;
    if (out.at(-1) && ctx.measureText(next).width > max && out.length < most) out.push(w); else out[out.length - 1] = next;
  }
  out.forEach((l, i) => fit(ctx, p, l, x, y + (i - (out.length - 1) / 2) * px * 1.25, max, weight, px, color, align));
}
function card(ctx, u, w, h, r, fill, x = -w / 2, y = -h / 2) {
  shadow(ctx, u, 40);
  pill(ctx, x, y, w, h, r, fill);
  noShadow(ctx);
}
/** A face: the picture, or the first letter of the name on the accent colour. */
function face(ctx, p, x, y, r, name, color) {
  const img = photoOf(p.photo);
  ctx.save();
  circle(ctx, x, y, r);
  if (img) {
    ctx.clip();
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  } else {
    const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, color || p.color);
    g.addColorStop(1, '#ffb340');
    ctx.fillStyle = g;
    ctx.fill();
    label(ctx, [...String(name || '?').replace(/^@/, '').trim()][0]?.toUpperCase() || '?', x, y + r * 0.05, font(p, 800, r * 0.95), '#fff');
  }
  ctx.restore();
}
function badge(ctx, x, y, r, color = '#1d9bf0') {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, k = i % 2 ? r * 0.84 : r; ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  pen(ctx, '#fff', r * 0.2);
  tick(ctx, x, y, r * 0.75, 1);
}
function tick(ctx, x, y, s, k) { partialLine(ctx, [x - s * 0.5, y, x - s * 0.12, y + s * 0.36, x + s * 0.52, y - s * 0.38], k); ctx.stroke(); }

/** Icons in a box of s x s round (0, 0), as paths. */
const ICONS = {
  heart(ctx, s) { ctx.moveTo(0, s * 0.42); ctx.bezierCurveTo(-s * 0.85, -s * 0.12, -s * 0.42, -s * 0.72, 0, -s * 0.24); ctx.bezierCurveTo(s * 0.42, -s * 0.72, s * 0.85, -s * 0.12, 0, s * 0.42); ctx.closePath(); },
  bell(ctx, s) { ctx.moveTo(-s * 0.42, s * 0.24); ctx.quadraticCurveTo(-s * 0.3, s * 0.1, -s * 0.3, -s * 0.12); ctx.bezierCurveTo(-s * 0.3, -s * 0.56, s * 0.3, -s * 0.56, s * 0.3, -s * 0.12); ctx.quadraticCurveTo(s * 0.3, s * 0.1, s * 0.42, s * 0.24); ctx.closePath(); ctx.moveTo(s * 0.12, s * 0.34); ctx.arc(0, s * 0.34, s * 0.12, 0, Math.PI); },
  comment(ctx, s) { roundRect(ctx, -s * 0.46, -s * 0.42, s * 0.92, s * 0.66, s * 0.2); ctx.moveTo(-s * 0.2, s * 0.22); ctx.lineTo(-s * 0.24, s * 0.46); ctx.lineTo(s * 0.06, s * 0.22); },
  share(ctx, s) { ctx.moveTo(s * 0.46, -s * 0.06); ctx.lineTo(s * 0.06, -s * 0.42); ctx.lineTo(s * 0.06, -s * 0.2); ctx.bezierCurveTo(-s * 0.3, -s * 0.18, -s * 0.46, s * 0.06, -s * 0.46, s * 0.4); ctx.bezierCurveTo(-s * 0.3, s * 0.14, -s * 0.12, s * 0.08, s * 0.06, s * 0.08); ctx.lineTo(s * 0.06, s * 0.3); ctx.closePath(); },
  save(ctx, s) { ctx.moveTo(-s * 0.3, -s * 0.44); ctx.lineTo(s * 0.3, -s * 0.44); ctx.lineTo(s * 0.3, s * 0.44); ctx.lineTo(0, s * 0.18); ctx.lineTo(-s * 0.3, s * 0.44); ctx.closePath(); },
  play(ctx, s) { ctx.moveTo(-s * 0.24, -s * 0.36); ctx.lineTo(s * 0.38, 0); ctx.lineTo(-s * 0.24, s * 0.36); ctx.closePath(); },
  person(ctx, s) { ctx.arc(0, -s * 0.18, s * 0.2, 0, TAU); ctx.moveTo(-s * 0.38, s * 0.42); ctx.bezierCurveTo(-s * 0.38, s * 0.02, s * 0.38, s * 0.02, s * 0.38, s * 0.42); ctx.closePath(); },
  phone(ctx, s) { ctx.moveTo(-s * 0.4, -s * 0.3); ctx.lineTo(-s * 0.18, -s * 0.44); ctx.lineTo(-s * 0.04, -s * 0.16); ctx.lineTo(-s * 0.18, -s * 0.04); ctx.quadraticCurveTo(-s * 0.08, s * 0.14, s * 0.06, s * 0.2); ctx.lineTo(s * 0.18, s * 0.06); ctx.lineTo(s * 0.44, s * 0.2); ctx.lineTo(s * 0.3, s * 0.42); ctx.bezierCurveTo(-s * 0.1, s * 0.46, -s * 0.46, s * 0.06, -s * 0.4, -s * 0.3); ctx.closePath(); },
  mail(ctx, s) { roundRect(ctx, -s * 0.44, -s * 0.32, s * 0.88, s * 0.64, s * 0.08); ctx.moveTo(-s * 0.4, -s * 0.24); ctx.lineTo(0, s * 0.08); ctx.lineTo(s * 0.4, -s * 0.24); },
  clock(ctx, s) { ctx.arc(0, 0, s * 0.42, 0, TAU); ctx.moveTo(0, -s * 0.24); ctx.lineTo(0, 0); ctx.lineTo(s * 0.18, s * 0.1); },
  globe(ctx, s) { ctx.arc(0, 0, s * 0.42, 0, TAU); ctx.moveTo(s * 0.18, 0); ctx.ellipse(0, 0, s * 0.18, s * 0.42, 0, 0, TAU); ctx.moveTo(-s * 0.42, 0); ctx.lineTo(s * 0.42, 0); },
  pin(ctx, s) { ctx.moveTo(-s * 0.2, -s * 0.44); ctx.lineTo(s * 0.2, -s * 0.44); ctx.lineTo(s * 0.14, -s * 0.06); ctx.lineTo(s * 0.3, s * 0.12); ctx.lineTo(-s * 0.3, s * 0.12); ctx.lineTo(-s * 0.14, -s * 0.06); ctx.closePath(); ctx.moveTo(0, s * 0.12); ctx.lineTo(0, s * 0.46); },
  cart(ctx, s) { ctx.moveTo(-s * 0.46, -s * 0.36); ctx.lineTo(-s * 0.3, -s * 0.36); ctx.lineTo(-s * 0.16, s * 0.14); ctx.lineTo(s * 0.32, s * 0.14); ctx.lineTo(s * 0.44, -s * 0.22); ctx.lineTo(-s * 0.26, -s * 0.22); ctx.moveTo(-s * 0.04, s * 0.34); ctx.arc(-s * 0.1, s * 0.34, s * 0.06, 0, TAU); ctx.moveTo(s * 0.3, s * 0.34); ctx.arc(s * 0.24, s * 0.34, s * 0.06, 0, TAU); },
};
const OUTLINED = new Set(['mail', 'clock', 'globe', 'cart']);
function icon(ctx, name, x, y, s, color, { line = OUTLINED.has(name), turn = 0, k = 1 } = {}) {
  at(ctx, x, y, k, () => {
    ctx.beginPath();
    ICONS[name](ctx, s);
    if (line) { pen(ctx, color, s * 0.09); ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); if (name === 'pin') { pen(ctx, color, s * 0.09); ctx.stroke(); } }
  }, turn);
}
/** A mouse pointer that comes from below, clicks at `t` and leaves. */
function pointer(ctx, u, T, t, x, y) {
  const k = eo3(win(T, t - 0.75, t - 0.1)), away = eio(win(T, t + 0.35, t + 0.9));
  if (k <= 0 || away >= 1) return;
  faded(ctx, k * (1 - away), () => at(ctx, x + (1 - k) * 190 * u + away * 60 * u, y + (1 - k) * 170 * u + away * 90 * u, press(T, t), () => {
    shadow(ctx, u, 14);
    ctx.beginPath();
    [[0, 0], [0, 58], [14, 46], [24, 68], [35, 63], [25, 42], [43, 41]].forEach(([a, b]) => ctx.lineTo(a * u, b * u));
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    noShadow(ctx);
    pen(ctx, '#111', 3.5 * u);
    ctx.stroke();
  }));
}
/** The ring of a tap. */
function ripple(ctx, u, T, t, x, y, r, color) {
  const k = win(T, t, t + 0.55);
  if (k <= 0 || k >= 1) return;
  faded(ctx, 1 - k, () => { circle(ctx, x, y, r * (0.3 + eo3(k))); pen(ctx, color, 7 * u * (1 - k) + 1); ctx.stroke(); });
}
/** A button that says something else after `t`. Returns its width. */
function button(ctx, p, u, T, t, { x, y = 0, h, text, done, color, ink = '#fff', off = '#3d3d42', max = 520 * u, align = 'center', r = h / 2 }) {
  const f = font(p, 800, h * 0.42);
  ctx.font = f;
  const wide = (s) => Math.min(max, ctx.measureText(s || '').width + h * 0.95), w = lerp(wide(text), wide(done || text), eio(win(T, t, t + 0.25))), was = T >= t && !!done;
  const cx = align === 'right' ? x - w / 2 : align === 'left' ? x + w / 2 : x;
  at(ctx, cx, y, press(T, t), () => {
    pill(ctx, -w / 2, -h / 2, w, h, r, was ? off : color);
    fit(ctx, p, was ? done : text, 0, h * 0.03, w - h * 0.5, 800, h * 0.42, was ? '#fff' : ink, 'center');
  });
  return w;
}
/** "12.4K" counted up: the number in the text grows, the rest stays. */
function counted(text, k) {
  const m = /^(\D*)([\d.,]+)(.*)$/s.exec(String(text ?? ''));
  if (!m || k >= 1) return String(text ?? '');
  const n = Number(m[2].replace(/,/g, '')), d = (m[2].split('.')[1] || '').length;
  if (!Number.isFinite(n)) return text;
  return `${m[1]}${(n * k).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: m[2].includes(',') })}${m[3]}`;
}

// ---- settings ----------------------------------------------------------------------------------

const text = (key, name) => [key, 'text', name], tint = (key, name) => [key, 'color', name], on = (key, name) => [key, 'toggle', name];
const NAME = text('name', 'Name'), HANDLE = text('handle', 'Handle'), PHOTO = ['photo', 'photo', 'Picture'], FONT = ['font', 'font', 'Font'];
const COLOR = tint('color', 'Accent'), CARD = tint('card', 'Card'), INK = tint('textColor', 'Text colour');
const RED = '#ff0033', PINK = '#ff2d55', BLUE = '#0a84ff', DARK = '#16161a';
const you = { name: 'Your Name', photo: '' }, dark = { card: DARK, textColor: '#ffffff', font: 'Montserrat' };
const G = (sub, id, name, dur, box, defaults, params, draw, extra) => ({ id, name, group: 'Social', sub, dur, box, defaults, params, draw, ownExit: true, ...extra });

export const SOCIAL_GRAPHICS = [
  // ---- subscribe ----
  G('subscribe', 'subBell', 'Subscribe and bell', 4, [720, 200], { text: 'Subscribe', done: 'Subscribed', color: RED, textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), text('done', 'After click'), tint('color', 'Button'), INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 124 * u, k = there(T, D), w = 480 * u;
      at(ctx, 0, 0, k, () => {
        shadow(ctx, u, 30);
        const bw = button(ctx, p, u, T, 1.2, { x: -h * 0.6, h, text: p.text, done: p.done, color: p.color, ink: p.textColor, max: w });
        noShadow(ctx);
        const x = -h * 0.6 + bw / 2 + h * 0.62, ring = win(T, 2, 3.1), hit = T >= 2;
        at(ctx, x, 0, press(T, 2), () => {
          pill(ctx, -h / 2, -h / 2, h, h, h / 2, hit ? p.color : '#3d3d42');
          icon(ctx, 'bell', 0, 0, h * 0.62, '#fff', { turn: Math.sin(ring * 26) * 0.45 * (1 - ring) });
        });
        ripple(ctx, u, T, 2, x, 0, h, p.color);
        pointer(ctx, u, T, T < 1.55 ? 1.2 : 2, T < 1.55 ? -h * 0.4 : x, h * 0.12);
      });
      return { w: 700 * u, h: h * 1.3 };
    }),
  G('subscribe', 'subCard', 'Channel card', 4.5, [900, 260], { ...you, name: 'Your Channel', info: '24K subscribers', text: 'Subscribe', done: 'Subscribed', verified: true, color: RED, ...dark }, [PHOTO, text('name', 'Channel'), text('info', 'Line below'), text('text', 'Button'), text('done', 'After click'), on('verified', 'Tick'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 860 * u, h = 220 * u, k = there(T, D), r = 74 * u, x = -w / 2 + 36 * u + r, tx = x + r + 30 * u, room = w / 2 - 330 * u - tx;
      faded(ctx, k, () => at(ctx, 0, (1 - k) * 140 * u, 1, () => {
        card(ctx, u, w, h, 44 * u, p.card);
        at(ctx, x, 0, backOut(win(T, 0.2, 0.7)), () => face(ctx, p, 0, 0, r, p.name));
        const n = fit(ctx, p, p.name, tx, -24 * u, room, 800, 42 * u, p.textColor);
        if (p.verified) badge(ctx, tx + n + 24 * u, -24 * u, 16 * u);
        faded(ctx, 0.65, () => fit(ctx, p, p.info, tx, 30 * u, room + 30 * u, 500, 30 * u, p.textColor));
        button(ctx, p, u, T, 1.6, { x: w / 2 - 36 * u, h: 88 * u, text: p.text, done: p.done, color: p.color, align: 'right', max: 270 * u });
        pointer(ctx, u, T, 1.6, w / 2 - 130 * u, 14 * u);
      }));
      return { w, h };
    }, { hot: true }),
  G('subscribe', 'subPill', 'Subscribe pill', 4, [560, 150], { text: 'Subscribe', color: RED, textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), tint('color', 'Colour'), INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 112 * u, a = backOut(win(T, 0, 0.4)) * (1 - eio(win(T, D - 0.25, D))), open = eio(win(T, 0.4, 0.95)) * (1 - eio(win(T, D - 0.7, D - 0.25)));
      ctx.font = font(p, 800, 48 * u);
      const tw = Math.min(520 * u, ctx.measureText(p.text).width), w = h + open * (tw + 44 * u);
      at(ctx, 0, 0, a, () => {
        card(ctx, u, w, h, h / 2, p.color);
        circle(ctx, -w / 2 + h / 2, 0, h * 0.36);
        ctx.fillStyle = p.textColor;
        ctx.fill();
        icon(ctx, 'play', -w / 2 + h / 2, 0, h * 0.42, p.color, { k: 1 + 0.12 * Math.max(0, Math.sin(T * 5)) * win(T, 1, 1.2) });
        ctx.save();
        ctx.beginPath();
        roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
        ctx.clip();
        faded(ctx, open, () => fit(ctx, p, p.text, -w / 2 + h + 2 * u, 2 * u, 520 * u, 800, 48 * u, p.textColor));
        ctx.restore();
      });
      return { w: h + tw + 44 * u, h };
    }),
  G('subscribe', 'subOutline', 'Subscribe outline', 4, [620, 170], { text: 'SUBSCRIBE', done: 'SUBSCRIBED', color: '#ffffff', textColor: '#111111', font: 'Montserrat' }, [text('text', 'Text'), text('done', 'After click'), tint('color', 'Colour'), tint('textColor', 'Text when filled'), FONT],
    (ctx, p, T, D, u) => {
      const h = 118 * u, w = 520 * u, k = eo3(win(T, 0, 0.8)), fill = eo3(win(T, 1.4, 1.75)), out = 1 - eio(win(T, D - 0.4, D));
      faded(ctx, out, () => at(ctx, 0, 0, press(T, 1.4), () => {
        ctx.beginPath();
        roundRect(ctx, -w / 2, -h / 2, w, h, 20 * u);
        pen(ctx, p.color, 7 * u);
        const len = 2 * (w + h);
        ctx.setLineDash([len * k, len]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.clip();
        circle(ctx, 0, 0, fill * w * 0.56);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.restore();
        faded(ctx, win(T, 0.3, 0.7), () => fit(ctx, p, fill > 0.4 ? p.done : p.text, 0, 3 * u, w - 60 * u, 900, 54 * u, fill > 0.4 ? p.textColor : p.color, 'center'));
      }));
      pointer(ctx, u, T, 1.4, 60 * u, 16 * u);
      return { w, h };
    }),
  G('subscribe', 'sub3d', 'Subscribe 3D press', 4, [620, 200], { text: 'SUBSCRIBE', done: 'THANK YOU!', color: '#ff2a2a', textColor: '#ffffff', font: 'Poppins' }, [text('text', 'Text'), text('done', 'After press'), tint('color', 'Button'), INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 540 * u, h = 124 * u, deep = 24 * u, k = there(T, D, 0.6), down = Math.sin(Math.PI * win(T, 1.25, 1.65)) * deep * 0.85, was = T > 1.45;
      at(ctx, 0, 0, k, () => {
        shadow(ctx, u, 30, 'rgba(0,0,0,0.4)', 14);
        pill(ctx, -w / 2, -h / 2 + deep, w, h, 34 * u, p.color);
        noShadow(ctx);
        pill(ctx, -w / 2, -h / 2 + deep, w, h, 34 * u, 'rgba(0,0,0,0.34)');
        at(ctx, 0, down, 1, () => {
          pill(ctx, -w / 2, -h / 2, w, h, 34 * u, p.color);
          const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
          g.addColorStop(0, 'rgba(255,255,255,0.38)'); g.addColorStop(0.5, 'rgba(255,255,255,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
          pill(ctx, -w / 2, -h / 2, w, h, 34 * u, g);
          fit(ctx, p, was ? p.done : p.text, 0, 3 * u, w - 70 * u, 900, 58 * u, p.textColor, 'center');
        });
        pointer(ctx, u, T, 1.42, 90 * u, 20 * u + down);
      });
      return { w, h: h + deep * 2 };
    }, { hot: true }),
  G('subscribe', 'subCorner', 'Corner reminder', 5, [560, 150], { ...you, name: 'Your Channel', text: 'New videos every week', color: RED, ...dark }, [PHOTO, text('name', 'Channel'), text('text', 'Line below'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 520 * u, h = 128 * u, k = eo3(win(T, 0, 0.5)) * (1 - eio(win(T, D - 0.45, D))), r = 44 * u, x = -w / 2 + 22 * u + r, tx = x + r + 20 * u, hop = Math.abs(Math.sin(win(T, 1.6, 2.3) * TAU)) * 10 * u;
      faded(ctx, k, () => at(ctx, (1 - k) * -w * 0.8, 0, 1, () => {
        card(ctx, u, w, h, 32 * u, p.card);
        pill(ctx, -w / 2, -h * 0.28, 8 * u, h * 0.56, 4 * u, p.color);
        face(ctx, p, x, 0, r, p.name);
        fit(ctx, p, p.name, tx, -20 * u, w / 2 - 96 * u - tx, 800, 32 * u, p.textColor);
        faded(ctx, 0.65, () => fit(ctx, p, p.text, tx, 22 * u, w / 2 - 96 * u - tx, 500, 24 * u, p.textColor));
        circle(ctx, w / 2 - 54 * u, -hop, 32 * u);
        ctx.fillStyle = p.color;
        ctx.fill();
        icon(ctx, 'bell', w / 2 - 54 * u, -hop, 42 * u, '#fff', { turn: Math.sin(T * 24) * 0.3 * win(T, 1.6, 1.8) * (1 - win(T, 2.3, 3)) });
      }));
      return { w, h };
    }),
  G('subscribe', 'subEnd', 'End screen', 8, null, { ...you, name: 'Your Channel', title: 'Thanks for watching', next: 'Watch next', text: 'Subscribe', done: 'Subscribed', color: RED, card: 'rgba(255,255,255,0.12)', background: 'rgba(8,8,12,0.78)', textColor: '#ffffff', font: 'Montserrat' }, [PHOTO, text('title', 'Title'), text('name', 'Channel'), text('text', 'Button'), text('done', 'After click'), text('next', 'Over the videos'), COLOR, tint('card', 'Video frames'), tint('background', 'Background'), INK, FONT],
    (ctx, p, T, D, u, W, H) => {
      const tall = H > W, k = win(T, 0, 0.4) * (1 - eio(win(T, D - 0.4, D))), s = (Math.min(W, H) / 1080) , up = (i) => { const e = eo3(win(T, 0.2 + i * 0.12, 0.9 + i * 0.12)); return [e, (1 - e) * 70 * s]; };
      faded(ctx, k, () => {
        ctx.fillStyle = p.background;
        ctx.fillRect(-W / 2, -H / 2, W, H);
        const left = tall ? 0 : -W * 0.25, y0 = tall ? -H * 0.24 : 0, max = tall ? W * 0.84 : W * 0.42;
        const part = (i, y, fn) => { const [e, dy] = up(i); faded(ctx, e, () => at(ctx, left, y0 + y * s + dy, 1, fn)); };
        part(0, -250, () => fit(ctx, p, p.title, 0, 0, max, 900, 76 * s, p.textColor, 'center'));
        part(1, -40, () => { circle(ctx, 0, 0, 128 * s); ctx.fillStyle = p.color; ctx.fill(); face(ctx, p, 0, 0, 118 * s, p.name); });
        part(2, 145, () => fit(ctx, p, p.name, 0, 0, max, 700, 48 * s, p.textColor, 'center'));
        part(3, 255, () => { button(ctx, p, u, T, 2, { x: 0, h: 108 * s, text: p.text, done: p.done, color: p.color, max: 460 * s }); pointer(ctx, s, T, 2, 70 * s, 16 * s); });
        const vw = tall ? W * 0.42 : W * 0.38, vh = (vw * 9) / 16;
        [0, 1].forEach((i) => {
          const [e, dy] = up(4 + i), x = tall ? (i ? 1 : -1) * W * 0.23 : W * 0.25, y = tall ? H * 0.24 : (i ? 1 : -1) * (vh / 2 + 20 * s) + 24 * s;
          faded(ctx, e, () => at(ctx, x, y + dy, 1, () => { pill(ctx, -vw / 2, -vh / 2, vw, vh, 22 * s, p.card); icon(ctx, 'play', 0, 0, 90 * s, p.textColor, { k: 1 + 0.06 * Math.sin(T * 3 + i) }); }));
        });
        const [e] = up(4);
        faded(ctx, e, () => fit(ctx, p, p.next, tall ? 0 : W * 0.25, tall ? H * 0.24 - vh / 2 - 60 * s : -vh - 40 * s, vw, 700, 40 * s, p.textColor, 'center'));
      });
      return { w: W, h: H };
    }, { full: true }),

  // ---- follow ----
  G('follow', 'followSmall', 'Follow button', 3.5, [420, 150], { text: 'Follow', done: 'Following', color: PINK, textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), text('done', 'After tap'), tint('color', 'Button'), INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 108 * u;
      at(ctx, 0, 0, there(T, D), () => {
        shadow(ctx, u, 26);
        button(ctx, p, u, T, 1.1, { x: 0, h, text: p.text, done: p.done ? `✓ ${p.done}` : '', color: p.color, ink: p.textColor, r: 26 * u });
        noShadow(ctx);
        ripple(ctx, u, T, 1.1, 0, 0, h * 1.3, p.color);
      });
      return { w: 400 * u, h };
    }),
  G('follow', 'followName', 'Name with a tick', 4, [760, 170], { ...you, handle: '@yourhandle', color: '#1d9bf0', textColor: '#ffffff', font: 'Montserrat' }, [PHOTO, NAME, HANDLE, tint('color', 'Tick'), INK, FONT],
    (ctx, p, T, D, u) => {
      const r = 66 * u, max = 540 * u, out = 1 - eio(win(T, D - 0.4, D));
      ctx.font = font(p, 800, 56 * u);
      const nw = Math.min(max, ctx.measureText(p.name).width), w = r * 2 + 28 * u + nw + 70 * u, x = -w / 2 + r, tx = x + r + 28 * u;
      faded(ctx, out, () => {
        at(ctx, x, 0, backOut(win(T, 0, 0.45)), () => { shadow(ctx, u, 24); circle(ctx, 0, 0, r); ctx.fillStyle = '#fff'; ctx.fill(); noShadow(ctx); face(ctx, p, 0, 0, r - 5 * u, p.name); });
        ctx.save();
        ctx.beginPath();
        ctx.rect(tx - 4 * u, -90 * u, (w - r * 2 + 40 * u) * eio(win(T, 0.3, 0.85)), 180 * u);
        ctx.clip();
        shadow(ctx, u, 14, 'rgba(0,0,0,0.45)', 3);
        const n = fit(ctx, p, p.name, tx, -20 * u, max, 800, 56 * u, p.textColor);
        faded(ctx, 0.8, () => fit(ctx, p, p.handle, tx, 36 * u, max, 500, 34 * u, p.textColor));
        noShadow(ctx);
        ctx.restore();
        at(ctx, tx + n + 32 * u, -20 * u, elasticOut(win(T, 0.8, 1.6)), () => badge(ctx, 0, 0, 24 * u, p.color));
      });
      return { w, h: r * 2 + 16 * u };
    }, { hot: true }),
  G('follow', 'followMore', 'Follow for more', 4, [700, 240], { text: 'Follow for more', handle: '@yourhandle', color: PINK, textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), HANDLE, tint('color', 'Colour'), INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 640 * u, k = there(T, D, 0.5);
      at(ctx, 0, 0, k, () => {
        shadow(ctx, u, 14, 'rgba(0,0,0,0.4)', 4);
        fit(ctx, p, p.text, 0, -44 * u, w, 900, 72 * u, p.textColor, 'center');
        noShadow(ctx);
        const h = 74 * u;
        ctx.font = font(p, 700, 38 * u);
        const tw = Math.min(w - 140 * u, ctx.measureText(p.handle).width) + 116 * u;
        at(ctx, 0, 46 * u, backOut(win(T, 0.35, 0.8)) * (1 + 0.03 * Math.sin(T * 5)), () => {
          card(ctx, u, tw, h, h / 2, p.color);
          icon(ctx, 'person', -tw / 2 + 44 * u, 0, 44 * u, '#fff');
          fit(ctx, p, p.handle, -tw / 2 + 76 * u, 2 * u, tw - 110 * u, 700, 38 * u, '#fff');
        });
      });
      return { w, h: 220 * u };
    }),
  G('follow', 'followSwipe', 'Swipe up card', 4.5, [640, 420], { ...you, handle: '@yourhandle', text: 'Swipe up to follow', color: PINK, ...dark }, [PHOTO, NAME, HANDLE, text('text', 'Text'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 560 * u, h = 270 * u, k = eo3(win(T, 0, 0.6)) * (1 - eio(win(T, D - 0.45, D))), up = ((T * 0.9) % 1), lift = Math.sin(up * Math.PI) * 12 * u;
      faded(ctx, k, () => at(ctx, 0, (1 - k) * 260 * u - lift, 1, () => {
        card(ctx, u, w, h, 44 * u, p.card, -w / 2, -40 * u);
        face(ctx, p, 0, -40 * u, 76 * u, p.name);
        pen(ctx, p.card, 10 * u);
        circle(ctx, 0, -40 * u, 80 * u);
        ctx.stroke();
        fit(ctx, p, p.name, 0, 76 * u, w - 80 * u, 800, 44 * u, p.textColor, 'center');
        faded(ctx, 0.65, () => fit(ctx, p, p.handle, 0, 122 * u, w - 80 * u, 500, 30 * u, p.textColor, 'center'));
        fit(ctx, p, p.text, 0, 184 * u, w - 80 * u, 700, 32 * u, p.color, 'center');
      }));
      pen(ctx, p.color, 11 * u);
      for (let i = 0; i < 2; i++) faded(ctx, k * Math.sin(((up + i * 0.2) % 1) * Math.PI), () => { const y = (-150 - i * 34 - up * 16) * u; ctx.beginPath(); ctx.moveTo(-34 * u, y + 18 * u); ctx.lineTo(0, y - 10 * u); ctx.lineTo(34 * u, y + 18 * u); ctx.stroke(); });
      return { w, h: 440 * u };
    }),
  G('follow', 'followQr', 'QR card', 6, [460, 620], { name: 'Your Name', link: 'https://framity.com', text: 'Scan to follow', color: '#111111', card: '#ffffff', textColor: '#111111', font: 'Montserrat' }, [text('link', 'Link'), NAME, text('text', 'Text'), tint('color', 'Code'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 420 * u, h = 560 * u, k = there(T, D, 0.55), qr = qrOf(p.link || ' '), q = 336 * u;
      at(ctx, 0, 0, k, () => {
        card(ctx, u, w, h, 40 * u, p.card);
        if (qr) {
          // drawn on whole steps, so no line shows between the squares
          const s = q / (qr.size + 2), y0 = -h / 2 + 40 * u, seen = win(T, 0.35, 1.1);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.dark(x, y) && (x + y) / (qr.size * 2) <= seen) ctx.rect(-q / 2 + (x + 1) * s, y0 + (y + 1) * s, s * 1.02, s * 1.02);
          ctx.fill();
        } else fit(ctx, p, 'This link is too long', 0, -60 * u, q, 700, 32 * u, p.textColor, 'center');
        fit(ctx, p, p.name, 0, 158 * u, w - 60 * u, 800, 44 * u, p.textColor, 'center');
        faded(ctx, 0.65, () => fit(ctx, p, p.text, 0, 212 * u, w - 60 * u, 600, 30 * u, p.textColor, 'center'));
      });
      return { w, h };
    }),

  // ---- like, comment, share ----
  G('like', 'doubleTap', 'Double tap', 3, [420, 440], { text: 'Double tap', color: PINK, textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), tint('color', 'Heart'), INK, FONT],
    (ctx, p, T, D, u) => {
      const out = 1 - eio(win(T, D - 0.35, D)), k = elasticOut(win(T, 0.85, 1.7));
      faded(ctx, out, () => {
        [0.4, 0.75].forEach((t) => { ripple(ctx, u, T, t, 0, -30 * u, 130 * u, '#ffffff'); });
        const touch = win(T, 0.15, 0.35) * (1 - win(T, 0.9, 1.1)), tap = Math.max(Math.sin(Math.PI * win(T, 0.32, 0.52)), Math.sin(Math.PI * win(T, 0.67, 0.87)));
        faded(ctx, touch * 0.85, () => { circle(ctx, 0, -30 * u, (46 - tap * 12) * u); ctx.fillStyle = '#fff'; ctx.fill(); });
        at(ctx, 0, -30 * u - eio(win(T, D - 0.8, D)) * 60 * u, k, () => { shadow(ctx, u, 40, 'rgba(0,0,0,0.35)', 8); icon(ctx, 'heart', 0, 0, 260 * u, p.color, { turn: -0.12 * (1 - win(T, 0.85, 1.3)) }); noShadow(ctx); });
        faded(ctx, win(T, 0, 0.3), () => { shadow(ctx, u, 12, 'rgba(0,0,0,0.5)', 3); fit(ctx, p, p.text, 0, 168 * u, 400 * u, 800, 52 * u, p.textColor, 'center'); noShadow(ctx); });
      });
      return { w: 400 * u, h: 420 * u };
    }, { hot: true }),
  G('like', 'likeCount', 'Like counter', 4, [460, 170], { count: '12,480', color: PINK, ...dark }, [text('count', 'Count'), tint('color', 'Heart'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 132 * u;
      ctx.font = font(p, 800, 62 * u);
      const tw = Math.min(420 * u, ctx.measureText(p.count).width), w = tw + 200 * u, k = win(T, 0.4, 2), beat = 1 + 0.16 * Math.max(0, Math.sin(T * 12)) * (k < 1 ? 1 : 0);
      at(ctx, 0, 0, there(T, D), () => {
        card(ctx, u, w, h, h / 2, p.card);
        const x = -w / 2 + 76 * u;
        icon(ctx, 'heart', x, 2 * u, 84 * u, p.color, { k: beat });
        for (let i = 0; i < 4; i++) { const q = (T * 0.9 + i * 0.25) % 1; if (k > 0 && k < 1) faded(ctx, (1 - q) * 0.8, () => icon(ctx, 'heart', x + Math.sin(i * 9 + q * 5) * 26 * u, -q * 150 * u, 34 * u, p.color)); }
        fit(ctx, p, counted(p.count, eo3(k)), x + 62 * u, 3 * u, tw, 800, 62 * u, p.textColor);
      });
      return { w, h };
    }),
  G('like', 'commentBubble', 'Comment bubble', 4, [760, 260], { ...you, handle: '@viewer', text: 'This is so good! Where can I get it?', color: BLUE, card: '#ffffff', textColor: '#111111', font: 'Montserrat' }, [PHOTO, HANDLE, ['text', 'area', 'Comment'], tint('color', 'Face'), tint('card', 'Bubble'), INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 700 * u, h = 210 * u, k = there(T, D, 0.45), r = 48 * u, x = -w / 2 + 34 * u + r;
      ctx.save();
      ctx.translate(-w * 0.36, h / 2 + 26 * u);
      ctx.scale(k || 0.0001, k || 0.0001);
      ctx.translate(w * 0.36, -h / 2 - 26 * u);
      shadow(ctx, u, 36);
      ctx.beginPath();
      roundRect(ctx, -w / 2, -h / 2, w, h, 40 * u);
      ctx.moveTo(-w * 0.4, h / 2 - 2 * u); ctx.lineTo(-w * 0.38, h / 2 + 30 * u); ctx.lineTo(-w * 0.3, h / 2 - 2 * u);
      ctx.fillStyle = p.card;
      ctx.fill();
      noShadow(ctx);
      face(ctx, p, x, 0, r, p.handle);
      faded(ctx, 0.55, () => fit(ctx, p, p.handle, x + r + 26 * u, -58 * u, w - 220 * u, 700, 28 * u, p.textColor));
      lines(ctx, p, p.text, x + r + 26 * u, 22 * u, w - 200 * u, 700, 38 * u, p.textColor);
      ctx.restore();
      return { w, h: h + 60 * u };
    }, { hot: true }),
  G('like', 'pinnedComment', 'Pinned comment', 4.5, [860, 270], { ...you, handle: '@yourhandle', text: 'The full recipe is in the description', pinned: 'Pinned', likes: '1.2K', color: PINK, ...dark }, [PHOTO, HANDLE, ['text', 'area', 'Comment'], text('pinned', 'Pin text'), text('likes', 'Likes'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 820 * u, h = 230 * u, k = there(T, D), r = 46 * u, x = -w / 2 + 34 * u + r, tx = x + r + 26 * u, drop = backOut(win(T, 0.6, 0.95));
      faded(ctx, k, () => at(ctx, 0, (1 - k) * 120 * u, 1, () => {
        card(ctx, u, w, h, 40 * u, p.card);
        face(ctx, p, x, 0, r, p.handle);
        faded(ctx, 0.6, () => { at(ctx, tx + 12 * u, -74 * u, drop, () => icon(ctx, 'pin', 0, 0, 30 * u, p.textColor, { turn: 0.5 })); fit(ctx, p, `${p.pinned} · ${p.handle}`, tx + 36 * u, -74 * u, w - 330 * u, 600, 26 * u, p.textColor); });
        lines(ctx, p, p.text, tx, 14 * u, w - 300 * u, 700, 36 * u, p.textColor);
        const liked = T > 1.7;
        icon(ctx, 'heart', w / 2 - 66 * u, -8 * u, 56 * u, liked ? p.color : p.textColor, { line: !liked, k: liked ? 0.7 + 0.3 * elasticOut(win(T, 1.7, 2.4)) : 1 });
        faded(ctx, 0.7, () => fit(ctx, p, p.likes, w / 2 - 66 * u, 42 * u, 100 * u, 600, 24 * u, p.textColor, 'center'));
      }));
      return { w, h };
    }),
  G('like', 'replyComment', 'Reply to a comment', 5, [700, 300], { ...you, handle: '@viewer', label: 'Replying to', text: 'Can you show how you made this?', color: PINK, card: '#ffffff', textColor: '#111111', font: 'Montserrat' }, [PHOTO, text('label', 'Line on top'), HANDLE, ['text', 'area', 'Comment'], tint('color', 'Face'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 620 * u, h = 260 * u, k = there(T, D, 0.55), r = 40 * u;
      at(ctx, 0, 0, k, () => {
        card(ctx, u, w, h, 34 * u, p.card);
        const x = -w / 2 + 32 * u + r, y = -h / 2 + 32 * u + r;
        face(ctx, p, x, y, r, p.handle);
        faded(ctx, 0.55, () => fit(ctx, p, `${p.label} ${p.handle}`, x + r + 20 * u, y, w - 170 * u, 600, 30 * u, p.textColor));
        const seen = win(T, 0.5, 1.2);
        ctx.save();
        ctx.beginPath();
        ctx.rect(-w / 2, y + r, w * (0.05 + 0.95 * seen), h);
        ctx.clip();
        lines(ctx, p, p.text, -w / 2 + 34 * u, 50 * u, w - 68 * u, 800, 46 * u, p.textColor);
        ctx.restore();
      }, (1 - k) * -0.08);
      return { w, h };
    }, { hot: true }),
  ...[['savePost', 'Save this post', 'save', 'Save for later', 'Saved', '#ffd60a'], ['sharePost', 'Share arrow', 'share', 'Share with a friend', 'Sent', '#30d158']].map(([id, name, what, words, done, color]) => G('like', id, name, 3.5, [640, 170], { text: words, done, color, ...dark }, [text('text', 'Text'), text('done', 'After tap'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 132 * u, hit = 1.2, was = T >= hit;
      ctx.font = font(p, 800, 44 * u);
      const tw = Math.min(440 * u, Math.max(ctx.measureText(p.text).width, ctx.measureText(p.done).width)), w = tw + 180 * u, x = -w / 2 + h / 2;
      at(ctx, 0, 0, there(T, D), () => {
        card(ctx, u, w, h, h / 2, p.card);
        at(ctx, x, 0, press(T, hit), () => {
          circle(ctx, 0, 0, h * 0.38);
          ctx.fillStyle = was ? p.color : 'rgba(127,127,127,0.28)';
          ctx.fill();
          const go = what === 'share' ? win(T, hit, hit + 0.5) : 0;
          ctx.save();
          circle(ctx, 0, 0, h * 0.38);
          ctx.clip();
          for (const d of go > 0 && go < 1 ? [go, go - 1] : [0]) icon(ctx, what, d * h * 0.9, -d * h * 0.3, h * 0.42, was ? '#111' : p.textColor, { line: !was, k: what === 'save' && was ? 0.7 + 0.3 * elasticOut(win(T, hit, hit + 0.8)) : 1 });
          ctx.restore();
        });
        ripple(ctx, u, T, hit, x, 0, h * 0.75, p.color);
        faded(ctx, Math.abs(win(T, hit - 0.12, hit + 0.12) * 2 - 1), () => fit(ctx, p, was && p.done ? p.done : p.text, x + h * 0.38 + 26 * u, 2 * u, tw, 800, 44 * u, p.textColor));
      });
      return { w, h };
    })),

  // ---- profile ----
  G('profile', 'handleBar', 'Handle bar', 4, [640, 130], { handle: '@yourhandle', color: PINK, ...dark }, [HANDLE, COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 96 * u;
      ctx.font = font(p, 700, 46 * u);
      const tw = Math.min(700 * u, ctx.measureText(p.handle).width), full = tw + h + 60 * u, k = eio(win(T, 0.15, 0.7)) * (1 - eio(win(T, D - 0.55, D - 0.1))), w = h + (full - h) * k;
      at(ctx, -(full - w) / 2, 0, backOut(win(T, 0, 0.3)) * (1 - win(T, D - 0.12, D)), () => {
        card(ctx, u, w, h, 24 * u, p.card);
        pill(ctx, -w / 2, -h / 2, h, h, 24 * u, p.color);
        icon(ctx, 'person', -w / 2 + h / 2, 0, h * 0.56, '#fff');
        ctx.save();
        ctx.beginPath();
        ctx.rect(-w / 2 + h, -h / 2, w - h - 10 * u, h);
        ctx.clip();
        fit(ctx, p, p.handle, -w / 2 + h + 28 * u, 2 * u, tw, 700, 46 * u, p.textColor);
        ctx.restore();
      });
      return { w: full, h };
    }),
  G('profile', 'accounts', 'All your accounts', 5, [720, 460], { title: 'Find me here', list: '@yourhandle\nyoursite.com\nhello@yoursite.com\n+91 98765 43210', color: PINK, ...dark }, [text('title', 'Title'), ['list', 'area', 'Accounts', { hint: 'One per line: a handle, a site, an email or a phone number' }], COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const items = rows(p.list).slice(0, 6), w = 660 * u, row = 92 * u, h = items.length * row + (p.title ? 80 * u : 0), out = 1 - eio(win(T, D - 0.4, D));
      const kind = (s) => (/^\S+@\S+\.\S+$/.test(s) ? 'mail' : /^\+?[\d\s()-]{6,}$/.test(s) ? 'phone' : /^\S+\.\S{2,}$/.test(s) ? 'globe' : 'person');
      faded(ctx, out, () => {
        if (p.title) { const k = eo3(win(T, 0, 0.45)); faded(ctx, k, () => { shadow(ctx, u, 12, 'rgba(0,0,0,0.4)', 3); fit(ctx, p, p.title, 0, -h / 2 + 34 * u + (1 - k) * 30 * u, w, 900, 54 * u, p.textColor, 'center'); noShadow(ctx); }); }
        items.forEach((s, i) => {
          const k = backOut(win(T, 0.25 + i * 0.16, 0.75 + i * 0.16), 1.1), y = -h / 2 + (p.title ? 80 * u : 0) + row * (i + 0.5), bh = 78 * u;
          faded(ctx, k, () => at(ctx, (1 - k) * (i % 2 ? 160 : -160) * u, y, 1, () => {
            card(ctx, u * 0.6, w, bh, 24 * u, p.card);
            circle(ctx, -w / 2 + 46 * u, 0, 27 * u);
            ctx.fillStyle = p.color;
            ctx.fill();
            icon(ctx, kind(s), -w / 2 + 46 * u, 0, 34 * u, '#fff');
            fit(ctx, p, s, -w / 2 + 92 * u, 2 * u, w - 120 * u, 700, 36 * u, p.textColor);
          }));
        });
      });
      return { w, h };
    }),
  G('profile', 'nameCard', 'Name card', 4.5, [860, 230], { ...you, text: 'Video creator', color: PINK, ...dark }, [PHOTO, NAME, text('text', 'What you do'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 176 * u, r = 100 * u;
      ctx.font = font(p, 800, 52 * u);
      const tw = Math.min(520 * u, Math.max(ctx.measureText(p.name).width, 260 * u)), w = r * 2 + tw + 90 * u, open = eio(win(T, 0.3, 0.85)) * (1 - eio(win(T, D - 0.75, D - 0.25))), x = -w / 2 + r;
      const cw = (w - r) * open;
      if (cw > 1) {
        card(ctx, u, cw, h, 30 * u, p.card, x, -h / 2);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, -h / 2, cw, h);
        ctx.clip();
        fit(ctx, p, p.name, x + r + 32 * u, -32 * u, tw, 800, 52 * u, p.textColor);
        pill(ctx, x + r + 32 * u, 12 * u, 56 * u * win(T, 0.8, 1.2), 6 * u, 3 * u, p.color);
        faded(ctx, 0.7, () => fit(ctx, p, p.text, x + r + 32 * u, 50 * u, tw, 500, 32 * u, p.textColor));
        ctx.restore();
      }
      at(ctx, x, 0, backOut(win(T, 0, 0.45)) * (1 - eio(win(T, D - 0.3, D))), () => { circle(ctx, 0, 0, r); ctx.fillStyle = p.color; ctx.fill(); face(ctx, p, 0, 0, r - 9 * u, p.name); });
      return { w, h: r * 2 };
    }, { hot: true }),
  G('profile', 'storyRing', 'Story ring', 4, [340, 420], { ...you, name: 'yourhandle', color: PINK, color2: '#ff9f0a', textColor: '#ffffff', font: 'Montserrat' }, [PHOTO, NAME, tint('color', 'Ring'), tint('color2', 'Ring, end'), INK, FONT],
    (ctx, p, T, D, u) => {
      const r = 130 * u, k = there(T, D, 0.55), draw = eio(win(T, 0.3, 1.2)), g = ctx.createLinearGradient(-r, r, r, -r);
      g.addColorStop(0, p.color2); g.addColorStop(1, p.color);
      at(ctx, 0, 0, k, () => {
        at(ctx, 0, -40 * u, 1, () => {
          ctx.save();
          ctx.rotate(T * 0.5);
          ctx.beginPath();
          ctx.arc(0, 0, r + 14 * u, 0, TAU * draw);
          pen(ctx, g, 12 * u);
          ctx.stroke();
          ctx.restore();
          at(ctx, 0, 0, press(T, 1.8), () => face(ctx, p, 0, 0, r, p.name));
        });
        shadow(ctx, u, 12, 'rgba(0,0,0,0.45)', 3);
        fit(ctx, p, p.name, 0, 156 * u, 330 * u, 700, 42 * u, p.textColor, 'center');
        noShadow(ctx);
      });
      return { w: 310 * u, h: 390 * u };
    }),
  G('profile', 'liveBadge', 'Live badge', 5, [420, 130], { text: 'LIVE', viewers: '1.4K', color: '#ff2020', card: 'rgba(0,0,0,0.6)', textColor: '#ffffff', font: 'Montserrat' }, [text('text', 'Text'), text('viewers', 'Watching'), tint('color', 'Colour'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 92 * u;
      ctx.font = font(p, 900, 46 * u);
      const a = ctx.measureText(p.text).width + 96 * u;
      ctx.font = font(p, 700, 40 * u);
      const b = p.viewers ? ctx.measureText(p.viewers).width + 104 * u : 0, w = a + b, x = -w / 2;
      at(ctx, 0, 0, there(T, D), () => {
        card(ctx, u, w, h, 22 * u, p.viewers ? p.card : p.color);
        pill(ctx, x, -h / 2, a, h, 22 * u, p.color);
        faded(ctx, 0.45 + 0.55 * Math.abs(Math.cos(T * 2.6)), () => { circle(ctx, x + 40 * u, 0, 13 * u); ctx.fillStyle = '#fff'; ctx.fill(); });
        label(ctx, p.text, x + 66 * u, 3 * u, font(p, 900, 46 * u), p.textColor, 'left');
        if (p.viewers) { icon(ctx, 'person', x + a + 40 * u, 0, 42 * u, p.textColor); label(ctx, counted(p.viewers, 0.7 + 0.3 * eo3(win(T, 0.3, 2))), x + a + 70 * u, 3 * u, font(p, 700, 40 * u), p.textColor, 'left'); }
      });
      return { w, h };
    }, { hot: true }),
  G('profile', 'followers', 'Follower counter', 5, [620, 380], { ...you, count: '100,000', text: 'followers', color: PINK, ...dark }, [PHOTO, NAME, text('count', 'Count'), text('text', 'Below the number'), COLOR, CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 560 * u, h = 330 * u, k = there(T, D), n = win(T, 0.5, 2.6), party = win(T, 2.6, 4);
      at(ctx, 0, 0, k, () => {
        card(ctx, u, w, h, 44 * u, p.card);
        face(ctx, p, 0, -h / 2, 70 * u, p.name);
        pen(ctx, p.card, 9 * u);
        circle(ctx, 0, -h / 2, 74 * u);
        ctx.stroke();
        at(ctx, 0, 12 * u, 1 + 0.1 * Math.sin(Math.PI * win(T, 2.6, 2.95)), () => fit(ctx, p, counted(p.count, eo3(n)), 0, 0, w - 70 * u, 900, 112 * u, p.textColor, 'center'));
        fit(ctx, p, p.text, 0, 102 * u, w - 70 * u, 700, 38 * u, p.color, 'center');
        if (party > 0 && party < 1) for (let i = 0; i < 26; i++) {
          const a = i * 2.4, d = (0.4 + ((i * 7) % 10) / 14) * eo3(party) * 380 * u;
          faded(ctx, 1 - party, () => at(ctx, Math.cos(a) * d, Math.sin(a) * d * 0.8 + party * party * 160 * u, 1, () => { ctx.fillStyle = [p.color, '#ffd60a', '#30d158', '#0a84ff'][i % 4]; ctx.fillRect(-8 * u, -5 * u, 16 * u, 10 * u); }, i + party * 9));
        }
      });
      return { w, h: h + 140 * u };
    }),

  // ---- messages ----
  G('messages', 'dots', 'Typing', 3.5, [420, 170], { ...you, text: 'is typing', color: BLUE, ...dark, font: 'Inter' }, [PHOTO, NAME, text('text', 'Text'), tint('color', 'Dots'), tint('card', 'Bubble'), INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 104 * u, w = 190 * u, r = 40 * u;
      at(ctx, 0, 0, there(T, D, 0.4), () => {
        face(ctx, p, -w / 2 - 6 * u, 30 * u, r, p.name);
        const x = -w / 2 + r + 14 * u;
        card(ctx, u, w, h, h / 2, p.card, x, -h / 2 + 14 * u);
        for (let i = 0; i < 3; i++) { const j = Math.max(0, Math.sin(T * 6 - i * 0.7)); circle(ctx, x + w / 2 + (i - 1) * 38 * u, 14 * u - j * 14 * u, 12 * u); ctx.fillStyle = p.color; faded(ctx, 0.5 + 0.5 * j, () => ctx.fill()); }
        shadow(ctx, u, 8, 'rgba(0,0,0,0.5)', 2);
        fit(ctx, p, `${p.name} ${p.text}`, x - 30 * u, -62 * u, 250 * u, 600, 27 * u, p.textColor);
        noShadow(ctx);
      });
      return { w: 400 * u, h: 180 * u };
    }),
  G('messages', 'incomingCall', 'Incoming call', 5, [620, 720], { ...you, name: 'Mom', text: 'is calling…', decline: 'Decline', accept: 'Accept', color: '#30d158', ...dark, font: 'Inter' }, [PHOTO, NAME, text('text', 'Text'), text('decline', 'Red button'), text('accept', 'Green button'), tint('color', 'Colour'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 560 * u, h = 660 * u, ring = (T % 1.6) < 0.8 ? Math.sin(T * 60) * 5 * u : 0;
      at(ctx, ring, 0, there(T, D), () => {
        card(ctx, u, w, h, 56 * u, p.card);
        for (let i = 0; i < 2; i++) { const q = (T * 0.7 + i * 0.5) % 1; faded(ctx, (1 - q) * 0.45, () => { circle(ctx, 0, -130 * u, (104 + q * 70) * u); ctx.fillStyle = p.color; ctx.fill(); }); }
        face(ctx, p, 0, -130 * u, 104 * u, p.name);
        fit(ctx, p, p.name, 0, 46 * u, w - 80 * u, 700, 58 * u, p.textColor, 'center');
        faded(ctx, 0.65, () => fit(ctx, p, p.text, 0, 102 * u, w - 80 * u, 500, 32 * u, p.textColor, 'center'));
        [['#ff3b30', p.decline, -130, 2.36], [p.color, p.accept, 130, 0]].forEach(([c, words, x, turn], i) => at(ctx, x * u, 206 * u, i ? 1 + 0.07 * Math.max(0, Math.sin(T * 8)) : 1, () => {
          circle(ctx, 0, 0, 54 * u);
          ctx.fillStyle = c;
          ctx.fill();
          icon(ctx, 'phone', 0, 0, 58 * u, '#fff', { turn: turn - (i ? 0 : 0) });
          faded(ctx, 0.75, () => fit(ctx, p, words, 0, 84 * u, 220 * u, 500, 26 * u, p.textColor, 'center'));
        }));
      });
      return { w, h };
    }, { hot: true }),
  ...[['reminder', 'Reminder', 'clock', 'Reminder', 'Sale ends tonight', 'Today, 9:00 pm', '#ff9f0a'], ['emailNote', 'Email', 'mail', 'New email', 'Your order is on its way', 'It arrives tomorrow. Tap to follow it.', BLUE]].map(([id, name, what, top, title, body, color]) => G('messages', id, name, 4, [900, 230], { top, title, text: body, time: 'now', color, card: 'rgba(250,250,252,0.96)', textColor: '#111111', font: 'Inter' }, [text('top', 'Line on top'), text('title', 'Title'), text('text', 'Text'), text('time', 'Time'), tint('color', 'Icon'), CARD, INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 860 * u, h = 200 * u, k = backOut(win(T, 0, 0.5), 1.1), out = eio(win(T, D - 0.4, D)), s = 104 * u, x = -w / 2 + 34 * u, tx = x + s + 30 * u, room = w / 2 - 40 * u - tx, wiggle = Math.sin(T * 30) * 0.18 * win(T, 0.6, 0.7) * (1 - win(T, 0.9, 1.4));
      faded(ctx, win(T, 0, 0.2) * (1 - out), () => at(ctx, 0, (k - 1) * 240 * u - out * 200 * u, 1, () => {
        card(ctx, u, w, h, 44 * u, p.card);
        pill(ctx, x, -s / 2, s, s, 26 * u, p.color);
        icon(ctx, what, x + s / 2, 0, 66 * u, '#fff', { turn: wiggle });
        faded(ctx, 0.55, () => { fit(ctx, p, p.top, tx, -54 * u, room - 130 * u, 600, 27 * u, p.textColor); fit(ctx, p, p.time, w / 2 - 40 * u, -54 * u, 130 * u, 500, 26 * u, p.textColor, 'right'); });
        fit(ctx, p, p.title, tx, -4 * u, room, 700, 40 * u, p.textColor);
        faded(ctx, 0.75, () => fit(ctx, p, p.text, tx, 48 * u, room, 400, 31 * u, p.textColor));
      }));
      return { w, h };
    })),

  // ---- actions ----
  G('actions', 'tapHere', 'Tap here', 4, [440, 360], { text: 'Tap here', color: '#ffffff', accent: PINK, font: 'Montserrat' }, [text('text', 'Text'), tint('color', 'Text colour'), tint('accent', 'Accent'), FONT],
    (ctx, p, T, D, u) => {
      const k = there(T, D), c = T % 1.2, down = Math.sin(Math.PI * win(c, 0.3, 0.6));
      at(ctx, 0, 0, k, () => {
        shadow(ctx, u, 14, 'rgba(0,0,0,0.45)', 4);
        fit(ctx, p, p.text, 0, -120 * u, 420 * u, 900, 66 * u, p.color, 'center');
        noShadow(ctx);
        ripple(ctx, u, c, 0.45, 0, -10 * u, 90 * u, p.accent);
        ripple(ctx, u, c, 0.58, 0, -10 * u, 70 * u, p.accent);
        // a hand with one finger out, its tip on (0, -10)
        at(ctx, 0, (-10 + (1 - down) * 22) * u, 1, () => {
          shadow(ctx, u, 18);
          ctx.beginPath();
          ctx.moveTo(-17 * u, 17 * u);
          ctx.arc(0, 17 * u, 17 * u, Math.PI, TAU);
          for (const [x, y, a, b] of [[17, 62, 17, 40], [64, 62, 40, 62], [84, 82, 84, 62], [84, 118, 84, 100], [54, 148, 84, 148], [20, 148, 37, 148], [-10, 136, 2, 148], [-46, 104, -28, 120], [-40, 72, -62, 86]]) ctx.quadraticCurveTo(a * u, b * u, x * u, y * u);
          ctx.lineTo(-17 * u, 90 * u);
          ctx.closePath();
          ctx.fillStyle = '#fff';
          ctx.fill();
          noShadow(ctx);
          pen(ctx, 'rgba(0,0,0,0.16)', 4 * u);
          for (const x of [22, 46, 68]) { ctx.beginPath(); ctx.moveTo(x * u, 72 * u); ctx.lineTo(x * u, 94 * u); ctx.stroke(); }
        });
      }, 0);
      return { w: 420 * u, h: 330 * u };
    }, { hot: true }),
  G('actions', 'swipeLeft', 'Swipe left', 4, [600, 200], { text: 'Swipe left', color: '#ffffff', direction: 'left', font: 'Montserrat' }, [text('text', 'Text'), tint('color', 'Colour'), ['direction', 'select', 'Arrows', { options: [['left', 'To the left'], ['right', 'To the right']] }], FONT],
    (ctx, p, T, D, u) => {
      const dir = p.direction === 'right' ? 1 : -1, k = eo3(win(T, 0, 0.45)) * (1 - eio(win(T, D - 0.35, D)));
      ctx.font = font(p, 800, 62 * u);
      const tw = Math.min(460 * u, ctx.measureText(p.text).width), w = tw + 170 * u;
      faded(ctx, k, () => {
        shadow(ctx, u, 12, 'rgba(0,0,0,0.45)', 3);
        fit(ctx, p, p.text, -dir * 80 * u + (1 - k) * -dir * 70 * u, 0, tw, 800, 62 * u, p.color, 'center');
        pen(ctx, p.color, 12 * u);
        for (let i = 0; i < 3; i++) faded(ctx, Math.sin((((T * 1.5 - i * 0.18) % 1) + 1) % 1 * Math.PI), () => { const x = dir * (tw / 2 - 40 * u + (i * 38 + ((T * 1.5) % 1) * 10) * u); ctx.beginPath(); ctx.moveTo(x, -28 * u); ctx.lineTo(x + dir * 26 * u, 0); ctx.lineTo(x, 28 * u); ctx.stroke(); });
        noShadow(ctx);
      });
      return { w, h: 110 * u };
    }),
  G('actions', 'partTwo', 'Part 2 soon', 4, [520, 260], { top: 'PART 2', text: 'coming soon', color: '#ffd60a', textColor: '#111111', font: 'Poppins' }, [text('top', 'Large text'), text('text', 'Small text'), tint('color', 'Colour'), INK, FONT],
    (ctx, p, T, D, u) => {
      const w = 460 * u, h = 200 * u, k = win(T, 0, 0.3), z = T < 0.3 ? 2.4 - 1.4 * eo3(k) : 1, out = 1 - eio(win(T, D - 0.35, D)), shake = T > 0.3 ? Math.sin(T * 70) * 7 * u * (1 - win(T, 0.3, 0.6)) : 0;
      faded(ctx, k * out, () => at(ctx, shake, 0, z, () => {
        card(ctx, u, w, h, 24 * u, p.color);
        pen(ctx, p.textColor, 5 * u);
        ctx.beginPath();
        roundRect(ctx, -w / 2 + 12 * u, -h / 2 + 12 * u, w - 24 * u, h - 24 * u, 16 * u);
        ctx.stroke();
        fit(ctx, p, p.top, 0, -24 * u, w - 70 * u, 900, 92 * u, p.textColor, 'center');
        const dots = '.'.repeat(Math.floor(T * 2.5) % 4);
        fit(ctx, p, p.text, 0, 54 * u, w - 90 * u, 700, 34 * u, p.textColor, 'center');
        label(ctx, dots, Math.min(w / 2 - 44 * u, ctx.measureText(p.text).width / 2 + 4 * u), 54 * u, font(p, 700, 34 * u), p.textColor, 'left');
      }, -0.07));
      return { w, h: 240 * u };
    }),
  G('actions', 'waitFor', 'Wait for it', 4, [640, 190], { text: 'Wait for it', color: '#ffffff', accent: '#ffd60a', time: 3, font: 'Montserrat' }, [text('text', 'Text'), tint('color', 'Text colour'), tint('accent', 'Bar'), ['time', 'range', 'Bar takes', { min: 0.5, max: 15, step: 0.1, suffix: 's' }], FONT],
    (ctx, p, T, D, u) => {
      const w = 560 * u, k = there(T, D, 0.45), q = win(T, 0.35, 0.35 + p.time), letters = [...String(p.text)];
      at(ctx, 0, 0, k, () => {
        shadow(ctx, u, 12, 'rgba(0,0,0,0.45)', 3);
        ctx.font = font(p, 900, 74 * u);
        const full = ctx.measureText(p.text).width, s = Math.min(1, w / full);
        at(ctx, 0, -26 * u, s, () => {
          let x = -full / 2;
          for (const [i, ch] of letters.entries()) { const cw = ctx.measureText(ch).width; label(ctx, ch, x, Math.sin(T * 6 - i * 0.55) * 8 * u, font(p, 900, 74 * u), p.color, 'left'); x += cw; }
        });
        noShadow(ctx);
        pill(ctx, -w / 2, 48 * u, w, 18 * u, 9 * u, 'rgba(127,127,127,0.45)');
        if (q > 0) pill(ctx, -w / 2, 48 * u, Math.max(18 * u, w * q), 18 * u, 9 * u, p.accent);
      });
      return { w, h: 170 * u };
    }),
  G('actions', 'orderNow', 'Order now', 4.5, [700, 250], { text: 'Order now', small: 'Free delivery', color: '#ff6b35', textColor: '#ffffff', font: 'Poppins' }, [text('text', 'Button'), text('small', 'Small line'), tint('color', 'Button colour'), INK, FONT],
    (ctx, p, T, D, u) => {
      const h = 132 * u;
      ctx.font = font(p, 800, 60 * u);
      const tw = Math.min(480 * u, ctx.measureText(p.text).width), w = tw + 210 * u, shine = (T % 1.8) / 0.7, roll = eo3(win(T, 0.3, 0.9));
      at(ctx, 0, -20 * u, there(T, D) * press(T, 2) * (1 + 0.02 * Math.sin(T * 5)), () => {
        card(ctx, u, w, h, h / 2, p.color);
        ctx.save();
        ctx.beginPath();
        roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
        ctx.clip();
        if (shine < 1) { ctx.fillStyle = 'rgba(255,255,255,0.3)'; const x = -w * 0.7 + shine * w * 1.4; ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + 50 * u, -h / 2); ctx.lineTo(x + 110 * u, -h / 2); ctx.lineTo(x + 60 * u, h / 2); ctx.fill(); }
        icon(ctx, 'cart', -w / 2 + 84 * u - (1 - roll) * 180 * u, 0, 74 * u, p.textColor);
        ctx.restore();
        fit(ctx, p, p.text, -w / 2 + 142 * u, 3 * u, tw, 800, 60 * u, p.textColor);
        if (p.small) faded(ctx, win(T, 0.5, 0.9), () => { shadow(ctx, u, 10, 'rgba(0,0,0,0.45)', 2); fit(ctx, p, p.small, 0, h / 2 + 42 * u, w, 600, 34 * u, p.textColor, 'center'); noShadow(ctx); });
        pointer(ctx, u, T, 2, w * 0.2, 20 * u);
      });
      return { w, h: 220 * u };
    }, { hot: true }),
];
