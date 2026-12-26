/*
 * Motion graphics: procedural, fully editable animated elements (subscribe buttons, counters,
 * callouts, progress bars, chat bubbles, animated maps…). A motion clip is
 *   { kind: 'motion', motion: { type, ...params } }
 * and is drawn here on the canvas, so the preview, the sidebar thumbnails and the export are the
 * same pixels. Everything is vector: no images, no per-frame allocations beyond small paths.
 *
 * Coordinates: drawn around (0, 0) (the clip's centre) in design pixels times `u` (= frame
 * height / 1080). A drawer returns the size of its box for the preview's handles. Full-frame
 * graphics (spotlight, progress bar, maps…) get the frame size W x H.
 *
 * Time: `T` is the time inside the graphic, `D` its length. A split clip keeps playing where the
 * first half stopped (motion.t0 / motion.len, see ops.split).
 */
import { FONT_FAMILIES } from './catalog';
import { drawMap, MAP_DEFAULTS } from './mapMotion';
import { drawRegionMap, REGION_DEFAULTS } from './regionMotion';
import { SAAS_GRAPHICS } from './saasKit';
import { loadPhoto } from './photo';
import { SOCIAL_GRAPHICS } from './socialKit';
import { hash, roundRect } from './draw';
import { backOut, clamp01, drawPin, eio, elasticOut, eo3, font, label, lerp, noShadow, partialLine, pill, shadow, win } from './motionKit';

export { drawPin, font };

function star(ctx, r, inner = 0.45, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}

function heart(ctx, s) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 0.9, -s * 0.2, -s * 0.45, -s * 0.85, 0, -s * 0.4);
  ctx.bezierCurveTo(s * 0.45, -s * 0.85, s * 0.9, -s * 0.2, 0, s * 0.35);
  ctx.closePath();
}

function checkMark(ctx, x, y, s, k) {
  // two strokes: down to the corner, then up
  const pts = [x - s * 0.45, y, x - s * 0.12, y + s * 0.32, x + s * 0.5, y - s * 0.35];
  partialLine(ctx, pts, k);
  ctx.stroke();
}

/** Wrap `text` to lines no wider than maxW with the current font. */
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

function formatNumber(v, decimals, commas) {
  const fixed = Math.abs(v).toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const body = commas ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int;
  return `${v < 0 ? '-' : ''}${body}${frac ? `.${frac}` : ''}`;
}

/** A tiny sample scene for previews of full-frame graphics (spotlight, REC frame…). */
function sampleScene(ctx, W, H) {
  const g = ctx.createLinearGradient(-W / 2, -H / 2, W / 2, H / 2);
  g.addColorStop(0, '#3b6ea8');
  g.addColorStop(1, '#22304a');
  ctx.fillStyle = g;
  ctx.fillRect(-W / 2, -H / 2, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(W * 0.28, -H * 0.2, H * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-W / 2, H * 0.18, W, H * 0.32);
}

// ---- the graphics --------------------------------------------------------------------------

/*
 * Each entry: id, name, group, hot (trending badge), dur (default seconds), box ([w, h] design
 * pixels, for thumbnails; full: true covers the frame), defaults, params (inspector controls) and
 * draw(ctx, p, T, D, u, W, H) -> { w, h }. ownExit: it animates its own way out.
 *
 * params: [key, type, label, extra] with type text | area | color | range | select | toggle | font
 */
const GRAPHICS = [
  // ---- social & CTA ----
  {
    id: 'subscribe', name: 'Subscribe click', group: 'Social', hot: true, dur: 4, box: [620, 170],
    defaults: { text: 'SUBSCRIBE', done: 'SUBSCRIBED', color: '#ff0033', textColor: '#ffffff', bell: true, cursor: true, font: 'Montserrat' },
    params: [['text', 'text', 'Text'], ['done', 'text', 'After click'], ['color', 'color', 'Button'], ['textColor', 'color', 'Text colour'], ['bell', 'toggle', 'Bell'], ['cursor', 'toggle', 'Cursor click'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const click = 1.25;
      const clicked = !p.cursor || T >= click;
      const h = 108 * u;
      const fs = 50 * u;
      ctx.font = font(p, 900, fs);
      const txt = clicked && p.cursor ? p.done || p.text : p.text;
      const tw = Math.max(ctx.measureText(p.text).width, ctx.measureText(p.done || p.text).width);
      const w = tw + 90 * u;
      const bellW = p.bell ? h + 22 * u : 0;
      const total = w + bellW;
      const x0 = -total / 2;
      const pop = backOut(win(T, 0, 0.45));
      const press = p.cursor ? 1 - 0.07 * Math.sin(Math.PI * win(T, click - 0.08, click + 0.12)) : 1;
      ctx.save();
      ctx.scale(pop * press, pop * press);
      shadow(ctx, u);
      pill(ctx, x0, -h / 2, w, h, h / 2, clicked && p.cursor ? '#3d3d42' : p.color);
      noShadow(ctx);
      label(ctx, txt, x0 + w / 2, 2 * u, font(p, 900, fs), p.textColor);
      if (p.bell) {
        const bx = x0 + w + 22 * u + h / 2;
        const bp = backOut(win(T, click + 0.15, click + 0.5));
        ctx.save();
        ctx.translate(bx, 0);
        ctx.scale(bp || 0.0001, bp || 0.0001);
        pill(ctx, -h / 2, -h / 2, h, h, h / 2, '#3d3d42');
        ctx.rotate(Math.sin(T * 22) * 0.35 * (1 - win(T, click + 0.5, click + 1.4)) * (T > click + 0.3 ? 1 : 0));
        const s = h * 0.24;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(-s, s * 0.7);
        ctx.quadraticCurveTo(-s * 0.9, -s * 1.1, 0, -s * 1.15);
        ctx.quadraticCurveTo(s * 0.9, -s * 1.1, s, s * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, s * 0.95, s * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (p.cursor) {
        // the pointer glides in, clicks, then leaves
        const inK = eio(win(T, 0.4, click - 0.05));
        const outK = eio(win(T, click + 0.5, click + 1.1));
        const cx = lerp(total * 0.7, x0 + w * 0.62, inK) + outK * total * 0.6;
        const cy = lerp(h * 1.6, h * 0.12, inK) + outK * h;
        const cs = 1 - 0.18 * Math.sin(Math.PI * win(T, click - 0.08, click + 0.12));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(cs, cs);
        if (T > click && T < click + 0.45) {
          ctx.strokeStyle = `rgba(255,255,255,${1 - win(T, click, click + 0.45)})`;
          ctx.lineWidth = 4 * u;
          ctx.beginPath();
          ctx.arc(0, 0, (20 + 50 * win(T, click, click + 0.45)) * u, 0, Math.PI * 2);
          ctx.stroke();
        }
        const k = 56 * u;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, k);
        ctx.lineTo(k * 0.27, k * 0.75);
        ctx.lineTo(k * 0.45, k * 1.08);
        ctx.lineTo(k * 0.6, k * 1.0);
        ctx.lineTo(k * 0.43, k * 0.68);
        ctx.lineTo(k * 0.75, k * 0.68);
        ctx.closePath();
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 3 * u;
        ctx.lineJoin = 'round';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      return { w: total, h };
    },
  },
  {
    id: 'follow', name: 'Follow card', group: 'Social', hot: true, dur: 4, box: [760, 220],
    defaults: { name: 'Your Name', handle: '@yourhandle', button: 'Follow', done: 'Following', accent: '#ff2d55', card: '#16161a', textColor: '#ffffff', verified: true, font: 'Montserrat' },
    params: [['name', 'text', 'Name'], ['handle', 'text', 'Handle'], ['button', 'text', 'Button'], ['done', 'text', 'After tap'], ['accent', 'color', 'Accent'], ['card', 'color', 'Card'], ['textColor', 'color', 'Text colour'], ['verified', 'toggle', 'Verified badge'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const w = 720 * u, h = 190 * u;
      const k = backOut(win(T, 0, 0.5));
      const dy = (1 - eo3(win(T, 0, 0.5))) * 120 * u;
      ctx.save();
      ctx.translate(0, dy);
      ctx.globalAlpha *= clamp01(win(T, 0, 0.25));
      ctx.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k);
      shadow(ctx, u, 40);
      pill(ctx, -w / 2, -h / 2, w, h, 40 * u, p.card);
      noShadow(ctx);
      // avatar with the first letter of the name
      const ar = 58 * u, ax = -w / 2 + 40 * u + ar;
      const g = ctx.createLinearGradient(ax - ar, -ar, ax + ar, ar);
      g.addColorStop(0, p.accent);
      g.addColorStop(1, '#ffb340');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ax, 0, ar, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, (p.name || '?').trim().charAt(0).toUpperCase(), ax, 3 * u, font(p, 800, 54 * u), '#fff');
      const tx = ax + ar + 26 * u;
      const nw = label(ctx, p.name, tx, -24 * u, font(p, 800, 40 * u), p.textColor, 'left');
      if (p.verified) {
        ctx.save();
        ctx.translate(tx + nw + 22 * u, -24 * u);
        star(ctx, 17 * u, 0.78, 8);
        ctx.fillStyle = '#1d9bf0';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3.5 * u;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        checkMark(ctx, 0, 0, 13 * u, 1);
        ctx.restore();
      }
      ctx.globalAlpha *= 0.65;
      label(ctx, p.handle, tx, 26 * u, font(p, 500, 32 * u), p.textColor, 'left');
      ctx.globalAlpha /= 0.65;
      // the button flips to "Following" after a tap
      const tap = 1.5;
      const done = T >= tap;
      const bw = 210 * u, bh = 76 * u, bx = w / 2 - 36 * u - bw;
      const press = 1 - 0.08 * Math.sin(Math.PI * win(T, tap - 0.1, tap + 0.12));
      ctx.save();
      ctx.translate(bx + bw / 2, 0);
      ctx.scale(press, press);
      pill(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2, done ? 'rgba(255,255,255,0.14)' : p.accent);
      label(ctx, done ? p.done : p.button, 0, 2 * u, font(p, 800, 32 * u), '#fff');
      ctx.restore();
      ctx.restore();
      return { w, h };
    },
  },
  {
    id: 'like', name: 'Like burst', group: 'Social', dur: 3, box: [360, 400],
    defaults: { color: '#ff2d55', count: '12.4K', textColor: '#ffffff', font: 'Montserrat' },
    params: [['color', 'color', 'Heart'], ['count', 'text', 'Count'], ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const s = 150 * u;
      const k = elasticOut(win(T, 0.05, 0.9));
      // ring and particles
      const r = win(T, 0.05, 0.6);
      if (r > 0 && r < 1) {
        ctx.strokeStyle = p.color;
        ctx.globalAlpha *= 1 - r;
        ctx.lineWidth = 14 * u * (1 - r);
        ctx.beginPath();
        ctx.arc(0, -10 * u, s * (0.4 + r * 0.9), 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + 0.3;
          const d = s * (0.6 + eo3(r) * 0.9);
          ctx.fillStyle = i % 2 ? p.color : '#ffd60a';
          ctx.beginPath();
          ctx.arc(Math.cos(a) * d, -10 * u + Math.sin(a) * d, 12 * u * (1 - r), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha /= 1 - r || 1;
      }
      ctx.save();
      ctx.translate(0, -10 * u);
      ctx.scale(k * (1 + 0.04 * Math.sin(T * 8) * win(T, 1, 1.4)), k);
      shadow(ctx, u, 30, 'rgba(255,45,85,0.45)', 6);
      heart(ctx, s);
      ctx.fillStyle = p.color;
      ctx.fill();
      noShadow(ctx);
      ctx.restore();
      if (p.count) {
        ctx.globalAlpha *= win(T, 0.5, 0.8);
        label(ctx, p.count, 0, s * 0.75 + (1 - eo3(win(T, 0.5, 0.8))) * 30 * u, font(p, 800, 56 * u), p.textColor);
      }
      return { w: s * 2.2, h: s * 2.4 };
    },
  },
  {
    id: 'notification', name: 'Phone notification', group: 'Social', hot: true, dur: 4, box: [980, 220],
    defaults: { app: 'MESSAGES', title: 'Mom', message: 'Did you see this?? 😂', time: 'now', accent: '#30d158', card: 'rgba(32,32,36,0.92)', textColor: '#ffffff', font: 'Inter' },
    params: [['app', 'text', 'App'], ['title', 'text', 'Title'], ['message', 'text', 'Message'], ['time', 'text', 'Time'], ['accent', 'color', 'Icon'], ['card', 'color', 'Card'], ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const w = 940 * u, h = 196 * u;
      const k = backOut(win(T, 0, 0.55), 1.2);
      const out = D - T < 0.45 ? eio(win(T, D - 0.45, D)) : 0;
      ctx.save();
      ctx.translate(0, (1 - k) * -260 * u - out * 260 * u);
      ctx.globalAlpha *= clamp01(win(T, 0, 0.2)) * (1 - out);
      shadow(ctx, u, 40);
      pill(ctx, -w / 2, -h / 2, w, h, 44 * u, p.card);
      noShadow(ctx);
      const is = 96 * u, ix = -w / 2 + 34 * u;
      pill(ctx, ix, -is / 2, is, is, 24 * u, p.accent);
      // a speech bubble glyph
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(ix + is / 2, -4 * u, is * 0.3, is * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ix + is * 0.3, is * 0.12);
      ctx.lineTo(ix + is * 0.26, is * 0.3);
      ctx.lineTo(ix + is * 0.45, is * 0.16);
      ctx.fill();
      const tx = ix + is + 28 * u;
      ctx.globalAlpha *= 0.6;
      label(ctx, p.app, tx, -52 * u, font(p, 600, 26 * u), p.textColor, 'left');
      label(ctx, p.time, w / 2 - 36 * u, -52 * u, font(p, 500, 26 * u), p.textColor, 'right');
      ctx.globalAlpha /= 0.6;
      label(ctx, p.title, tx, -6 * u, font(p, 700, 38 * u), p.textColor, 'left');
      ctx.font = font(p, 400, 34 * u);
      let msg = p.message || '';
      const maxW = w / 2 - 36 * u - tx;
      while (msg.length > 1 && ctx.measureText(msg).width > maxW) msg = msg.slice(0, -2) + '…';
      label(ctx, msg, tx, 42 * u, font(p, 400, 34 * u), p.textColor, 'left');
      ctx.restore();
      return { w, h };
    },
    ownExit: true,
  },
  {
    id: 'chat', name: 'Chat bubbles', group: 'Social', hot: true, dur: 5, box: [800, 560],
    defaults: { messages: 'Where are you?\nLanding in 10 min ✈️\nNo way!! 😍', them: '#3a3a3c', me: '#0a84ff', textColor: '#ffffff', gap: 1, typing: true, font: 'Inter' },
    params: [['messages', 'area', 'Messages', { hint: 'One message per line. Lines take turns: them, you, them…' }], ['them', 'color', 'Their bubble'], ['me', 'color', 'Your bubble'], ['textColor', 'color', 'Text colour'], ['gap', 'range', 'Pace (s)', { min: 0.3, max: 3, step: 0.05 }], ['typing', 'toggle', 'Typing dots'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const msgs = lines(p.messages);
      const fs = 38 * u, lh = fs * 1.25, pad = 26 * u, maxW = 520 * u, W = 760 * u;
      ctx.font = font(p, 500, fs);
      const items = msgs.map((m, i) => {
        const ls = wrap(ctx, m, maxW);
        const bw = Math.max(...ls.map((l) => ctx.measureText(l).width)) + pad * 2;
        return { ls, bw, bh: ls.length * lh + pad * 1.3, me: i % 2 === 1 };
      });
      const gap = 18 * u;
      const H = items.reduce((s, it) => s + it.bh + gap, -gap);
      let y = -H / 2;
      const step = Math.max(0.3, p.gap || 1);
      items.forEach((it, i) => {
        const at = 0.2 + i * step;
        const tdots = p.typing && !it.me ? 0.55 : 0;
        const k = backOut(win(T, at + tdots, at + tdots + 0.35));
        const x = it.me ? W / 2 - it.bw : -W / 2;
        const color = it.me ? p.me : p.them;
        if (T >= at && T < at + tdots) {
          // typing indicator in their bubble's place
          const tw = 120 * u, th = 72 * u;
          pill(ctx, x, y, tw, th, th / 2, color);
          for (let d = 0; d < 3; d++) {
            const b = Math.sin((T - at) * 12 - d * 0.9) * 0.5 + 0.5;
            ctx.fillStyle = `rgba(255,255,255,${0.4 + b * 0.6})`;
            ctx.beginPath();
            ctx.arc(x + tw / 2 + (d - 1) * 26 * u, y + th / 2 - b * 6 * u, 9 * u, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (k > 0) {
          ctx.save();
          const ox = it.me ? x + it.bw : x;
          ctx.translate(ox, y + it.bh);
          ctx.scale(k, k);
          ctx.translate(-ox, -(y + it.bh));
          pill(ctx, x, y, it.bw, it.bh, 34 * u, color);
          it.ls.forEach((l, j) => label(ctx, l, x + pad, y + pad * 0.65 + lh * (j + 0.5), font(p, 500, fs), p.textColor, 'left'));
          ctx.restore();
        }
        y += it.bh + gap;
      });
      return { w: W, h: Math.max(H, 100 * u) };
    },
  },
  {
    id: 'swipe', name: 'Link in bio', group: 'Social', dur: 4, box: [460, 380],
    defaults: { text: 'Link in bio', color: '#ffffff', direction: 'down', font: 'Montserrat' },
    params: [['text', 'text', 'Text'], ['color', 'color', 'Colour'], ['direction', 'select', 'Arrows', { options: [['down', 'Point down'], ['up', 'Point up']] }], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const up = p.direction === 'up';
      const k = eo3(win(T, 0, 0.4));
      ctx.globalAlpha *= k;
      const ty = up ? 120 * u : -120 * u;
      label(ctx, p.text, 0, ty + (1 - k) * 30 * u, font(p, 800, 58 * u), p.color);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 12 * u;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const ph = ((T * 1.6 - i * 0.18) % 1 + 1) % 1;
        const a = Math.sin(ph * Math.PI);
        ctx.globalAlpha = a * k;
        const y = (up ? -1 : 1) * (i * 46 - 20) * u + (up ? 40 * u : -20 * u) + (up ? -1 : 1) * ph * 12 * u;
        ctx.beginPath();
        ctx.moveTo(-40 * u, y - (up ? -20 : 20) * u);
        ctx.lineTo(0, y + (up ? -20 : 20) * u);
        ctx.lineTo(40 * u, y - (up ? -20 : 20) * u);
        ctx.stroke();
      }
      return { w: 460 * u, h: 360 * u };
    },
  },

  // ---- highlight & annotate ----
  {
    id: 'circle', name: 'Hand-drawn circle', group: 'Annotate', hot: true, dur: 3, box: [560, 340],
    defaults: { color: '#ff3b30', width: 12, w: 520, h: 300, speed: 0.6, wobble: 0.5 },
    params: [['color', 'color', 'Colour'], ['width', 'range', 'Line width', { min: 2, max: 40, step: 1 }], ['w', 'range', 'Width', { min: 60, max: 1800, step: 1 }], ['h', 'range', 'Height', { min: 40, max: 1800, step: 1 }], ['speed', 'range', 'Draw time', { min: 0.15, max: 3, step: 0.05, suffix: 's' }], ['wobble', 'range', 'Wobble', { min: 0, max: 1, step: 0.01 }]],
    draw(ctx, p, T, D, u) {
      const rx = (p.w / 2) * u, ry = (p.h / 2) * u;
      const n = 90;
      const pts = new Float32Array((n + 1) * 2);
      const w = p.wobble ?? 0.5;
      for (let i = 0; i <= n; i++) {
        // a bit more than a full turn, drifting outwards, like a real pen stroke
        const a = -Math.PI * 0.6 + (i / n) * Math.PI * 2.18;
        const j = 1 + w * (0.035 * Math.sin(a * 3 + 1.3) + 0.05 * (i / n));
        pts[i * 2] = Math.cos(a) * rx * j;
        pts[i * 2 + 1] = Math.sin(a) * ry * j - w * 0.04 * ry * (i / n);
      }
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * u;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      partialLine(ctx, pts, eio(win(T, 0.05, 0.05 + (p.speed || 0.6))));
      ctx.stroke();
      return { w: rx * 2.3, h: ry * 2.3 };
    },
  },
  {
    id: 'arrow', name: 'Drawn arrow', group: 'Annotate', hot: true, dur: 3, box: [520, 300],
    defaults: { color: '#ffd60a', width: 14, length: 440, bend: 0.35, speed: 0.6, head: true },
    params: [['color', 'color', 'Colour'], ['width', 'range', 'Line width', { min: 2, max: 40, step: 1 }], ['length', 'range', 'Length', { min: 80, max: 1600, step: 1 }], ['bend', 'range', 'Bend', { min: -1, max: 1, step: 0.01 }], ['speed', 'range', 'Draw time', { min: 0.15, max: 3, step: 0.05, suffix: 's' }], ['head', 'toggle', 'Arrow head']],
    draw(ctx, p, T, D, u) {
      const L = p.length * u, b = (p.bend ?? 0.35) * L;
      const n = 40;
      const pts = new Float32Array((n + 1) * 2);
      for (let i = 0; i <= n; i++) {
        const k = i / n, m = 1 - k;
        pts[i * 2] = m * m * (-L / 2) + k * k * (L / 2);
        pts[i * 2 + 1] = 2 * m * k * -b;
      }
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * u;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const k = eio(win(T, 0.05, 0.05 + (p.speed || 0.6)));
      const head = partialLine(ctx, pts, k);
      ctx.stroke();
      if (p.head && head && k > 0.6) {
        const s = (30 + p.width * 1.4) * u * eo3(win(k, 0.6, 1));
        ctx.beginPath();
        ctx.moveTo(head.x + Math.cos(head.ang + 2.6) * s, head.y + Math.sin(head.ang + 2.6) * s);
        ctx.lineTo(head.x, head.y);
        ctx.lineTo(head.x + Math.cos(head.ang - 2.6) * s, head.y + Math.sin(head.ang - 2.6) * s);
        ctx.stroke();
      }
      return { w: L + 60 * u, h: Math.abs(b) + 120 * u };
    },
  },
  {
    id: 'marker', name: 'Highlighter swipe', group: 'Annotate', dur: 3, box: [640, 120],
    defaults: { color: '#ffe600', w: 600, h: 90, opacity: 0.55, speed: 0.45, tilt: -2 },
    params: [['color', 'color', 'Colour'], ['w', 'range', 'Width', { min: 40, max: 2000, step: 1 }], ['h', 'range', 'Height', { min: 10, max: 400, step: 1 }], ['opacity', 'range', 'Opacity', { min: 0.1, max: 1, step: 0.01 }], ['speed', 'range', 'Swipe time', { min: 0.1, max: 2, step: 0.05, suffix: 's' }], ['tilt', 'range', 'Tilt', { min: -10, max: 10, step: 0.5, suffix: '°' }]],
    draw(ctx, p, T, D, u) {
      const w = p.w * u, h = p.h * u;
      const k = eo3(win(T, 0.05, 0.05 + (p.speed || 0.45)));
      ctx.rotate(((p.tilt || 0) * Math.PI) / 180);
      ctx.globalAlpha *= p.opacity ?? 0.55;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      const x1 = -w / 2 + w * k;
      // slightly ragged ends, like a felt tip
      ctx.moveTo(-w / 2, -h / 2 + h * 0.08);
      ctx.lineTo(x1, -h / 2);
      ctx.quadraticCurveTo(x1 + h * 0.18, 0, x1, h / 2);
      ctx.lineTo(-w / 2 + h * 0.06, h / 2 - h * 0.05);
      ctx.quadraticCurveTo(-w / 2 - h * 0.12, 0, -w / 2, -h / 2 + h * 0.08);
      ctx.fill();
      return { w, h: h * 1.2 };
    },
  },
  {
    id: 'callout', name: 'Callout label', group: 'Annotate', hot: true, dur: 4, box: [640, 300],
    defaults: { text: 'Look at this!', color: '#ffffff', accent: '#ff6b35', textColor: '#111111', side: 'right', font: 'Montserrat' },
    params: [['text', 'text', 'Text'], ['accent', 'color', 'Line & dot'], ['color', 'color', 'Label'], ['textColor', 'color', 'Text colour'], ['side', 'select', 'Side', { options: [['right', 'Label right'], ['left', 'Label left']] }], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const s = p.side === 'left' ? -1 : 1;
      const dot = { x: -280 * u * s, y: 90 * u };
      const elbow = { x: -160 * u * s, y: -40 * u };
      const end = { x: -20 * u * s, y: -40 * u };
      // pulsing anchor dot
      const pop = backOut(win(T, 0, 0.3));
      ctx.fillStyle = p.accent;
      ctx.globalAlpha *= 0.35 * (1 - ((T * 1.2) % 1));
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, (16 + 26 * ((T * 1.2) % 1)) * u * pop, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha /= 0.35 * (1 - ((T * 1.2) % 1)) || 1;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 14 * u * pop, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 6 * u;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      partialLine(ctx, [dot.x, dot.y, elbow.x, elbow.y, end.x, end.y], eio(win(T, 0.2, 0.7)));
      ctx.stroke();
      const lk = eo3(win(T, 0.6, 0.95));
      if (lk > 0) {
        ctx.font = font(p, 800, 44 * u);
        const tw = ctx.measureText(p.text).width + 48 * u;
        const bh = 78 * u;
        ctx.save();
        ctx.beginPath();
        const bx = s > 0 ? end.x : end.x - tw;
        ctx.rect(s > 0 ? bx : bx + tw * (1 - lk), end.y - bh / 2 - 4 * u, tw * lk, bh + 8 * u);
        ctx.clip();
        shadow(ctx, u, 18);
        pill(ctx, bx, end.y - bh / 2, tw, bh, 16 * u, p.color);
        noShadow(ctx);
        label(ctx, p.text, bx + tw / 2, end.y + 2 * u, font(p, 800, 44 * u), p.textColor);
        ctx.restore();
      }
      return { w: 640 * u, h: 300 * u };
    },
  },
  {
    id: 'burst', name: 'Emphasis lines', group: 'Annotate', dur: 2.5, box: [420, 420],
    defaults: { color: '#ffd60a', count: 8, width: 12, size: 170, loop: true },
    params: [['color', 'color', 'Colour'], ['count', 'range', 'Lines', { min: 3, max: 16, step: 1 }], ['width', 'range', 'Line width', { min: 2, max: 30, step: 1 }], ['size', 'range', 'Size', { min: 40, max: 600, step: 1 }], ['loop', 'toggle', 'Repeat']],
    draw(ctx, p, T, D, u) {
      const per = 1.1;
      const t = p.loop ? T % per : Math.min(T, per);
      const out = eo3(win(t, 0, 0.35));
      const back = eio(win(t, 0.35, 0.8));
      const R = p.size * u;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width * u;
      ctx.lineCap = 'round';
      const n = Math.round(p.count || 8);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const r0 = R * (0.45 + 0.55 * back), r1 = R * (0.45 + 0.55 * out);
        if (r1 - r0 < 0.5) continue;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.stroke();
      }
      return { w: R * 2.2, h: R * 2.2 };
    },
  },
  {
    id: 'spotlight', name: 'Spotlight focus', group: 'Annotate', full: true, dur: 4,
    defaults: { x: 0, y: 0, radius: 260, darkness: 0.72, feather: 90, color: '#000000' },
    params: [['x', 'range', 'Centre X', { min: -0.5, max: 0.5, step: 0.005 }], ['y', 'range', 'Centre Y', { min: -0.5, max: 0.5, step: 0.005 }], ['radius', 'range', 'Radius', { min: 30, max: 1200, step: 1 }], ['feather', 'range', 'Softness', { min: 0, max: 400, step: 1 }], ['darkness', 'range', 'Darkness', { min: 0.1, max: 1, step: 0.01 }], ['color', 'color', 'Colour']],
    draw(ctx, p, T, D, u, W, H) {
      const k = eio(win(T, 0, 0.7));
      const r = lerp(Math.hypot(W, H), p.radius * u, k) * (1 + 0.015 * Math.sin(T * 3));
      const cx = p.x * W, cy = p.y * H, f = Math.max(1, p.feather * u);
      const g = ctx.createRadialGradient(cx, cy, Math.max(0, r - f / 2), cx, cy, r + f / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, p.color);
      ctx.globalAlpha *= p.darkness;
      ctx.fillStyle = g;
      ctx.fillRect(-W / 2, -H / 2, W, H);
      return { w: W, h: H };
    },
  },
  {
    id: 'speedLines', name: 'Anime speed lines', group: 'Annotate', full: true, dur: 2.5,
    defaults: { color: '#ffffff', density: 70, inner: 0.38, opacity: 0.85 },
    params: [['color', 'color', 'Colour'], ['density', 'range', 'Lines', { min: 20, max: 200, step: 1 }], ['inner', 'range', 'Clear centre', { min: 0.05, max: 0.9, step: 0.01 }], ['opacity', 'range', 'Opacity', { min: 0.1, max: 1, step: 0.01 }]],
    draw(ctx, p, T, D, u, W, H) {
      const R = Math.hypot(W, H) * 0.6;
      const f = Math.floor(T * 14);
      const n = Math.round(p.density);
      ctx.fillStyle = p.color;
      ctx.globalAlpha *= (p.opacity ?? 0.85) * eo3(win(T, 0, 0.2));
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (hash(i * 7 + f) - 0.5) * 0.08;
        const w = (0.004 + hash(i + f * 3) * 0.012) * Math.PI * 2;
        const r0 = R * (p.inner + hash(i * 3 + f * 5) * 0.25) * (Math.min(W, H) / Math.max(W, H) + 0.4);
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a - w) * R, Math.sin(a - w) * R);
        ctx.lineTo(Math.cos(a + w) * R, Math.sin(a + w) * R);
        ctx.closePath();
      }
      ctx.fill();
      return { w: W, h: H };
    },
  },

  // ---- info & data ----
  {
    id: 'counter', name: 'Number counter', group: 'Data', hot: true, dur: 4, box: [760, 280],
    defaults: { from: 0, to: 10000, prefix: '$', suffix: '', decimals: 0, commas: true, label: 'MONTHLY REVENUE', time: 1.8, color: '#ffffff', accent: '#30d158', font: 'Montserrat' },
    params: [['from', 'number', 'From'], ['to', 'number', 'To'], ['prefix', 'text', 'Prefix'], ['suffix', 'text', 'Suffix'], ['decimals', 'range', 'Decimals', { min: 0, max: 3, step: 1 }], ['commas', 'toggle', 'Thousands separators'], ['label', 'text', 'Label'], ['time', 'range', 'Count time', { min: 0.2, max: 10, step: 0.1, suffix: 's' }], ['color', 'color', 'Number'], ['accent', 'color', 'Label'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const k = eo3(win(T, 0.15, 0.15 + (p.time || 1.8)));
      const v = lerp(Number(p.from) || 0, Number(p.to) || 0, k);
      const punch = 1 + 0.08 * Math.sin(Math.PI * win(T, 0.15 + (p.time || 1.8), 0.4 + (p.time || 1.8)));
      const appear = backOut(win(T, 0, 0.4));
      ctx.save();
      ctx.scale(appear * punch, appear * punch);
      shadow(ctx, u, 20, 'rgba(0,0,0,0.5)', 4);
      label(ctx, `${p.prefix || ''}${formatNumber(v, p.decimals | 0, p.commas)}${p.suffix || ''}`, 0, -10 * u, font(p, 900, 150 * u), p.color);
      noShadow(ctx);
      ctx.restore();
      if (p.label) {
        ctx.globalAlpha *= eo3(win(T, 0.3, 0.7));
        label(ctx, p.label, 0, 100 * u, font(p, 800, 40 * u), p.accent);
      }
      return { w: 760 * u, h: 280 * u };
    },
  },
  {
    id: 'progress', name: 'Video progress bar', group: 'Data', hot: true, full: true, dur: 10,
    defaults: { color: '#ff6b35', track: 'rgba(255,255,255,0.25)', thickness: 14, position: 'bottom', margin: 0, glow: true, rounded: true },
    params: [['color', 'color', 'Bar'], ['track', 'color', 'Track'], ['thickness', 'range', 'Thickness', { min: 2, max: 60, step: 1 }], ['position', 'select', 'Position', { options: [['bottom', 'Bottom'], ['top', 'Top']] }], ['margin', 'range', 'Inset', { min: 0, max: 200, step: 1 }], ['glow', 'toggle', 'Glow'], ['rounded', 'toggle', 'Rounded']],
    draw(ctx, p, T, D, u, W, H) {
      const th = p.thickness * u, m = p.margin * u;
      const y = p.position === 'top' ? -H / 2 + m : H / 2 - th - m;
      const x = -W / 2 + m, w = W - m * 2;
      const r = p.rounded ? th / 2 : 0;
      pill(ctx, x, y, w, th, r, p.track);
      const fw = Math.max(r * 2, w * clamp01(T / D));
      if (p.glow) shadow(ctx, u, 18, p.color, 0);
      pill(ctx, x, y, fw, th, r, p.color);
      noShadow(ctx);
      return { w: W, h: H };
    },
    ownExit: true,
  },
  {
    id: 'bars', name: 'Bar chart', group: 'Data', dur: 5, box: [860, 600],
    defaults: { title: 'Growth', values: '25, 48, 62, 100', labels: '2023, 2024, 2025, 2026', color: '#0a84ff', highlight: '#ff6b35', textColor: '#ffffff', showValues: true, suffix: '%', font: 'Montserrat' },
    params: [['title', 'text', 'Title'], ['values', 'text', 'Values', { hint: 'Comma-separated numbers' }], ['labels', 'text', 'Labels', { hint: 'Comma-separated' }], ['suffix', 'text', 'Value suffix'], ['color', 'color', 'Bars'], ['highlight', 'color', 'Last bar'], ['textColor', 'color', 'Text colour'], ['showValues', 'toggle', 'Show values'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const vals = list(p.values).map(Number).filter(Number.isFinite);
      const labs = list(p.labels);
      const n = Math.max(1, vals.length);
      const W = 800 * u, H = 420 * u, top = -230 * u;
      const max = Math.max(1e-6, ...vals.map(Math.abs));
      if (p.title) {
        ctx.globalAlpha *= eo3(win(T, 0, 0.4));
        label(ctx, p.title, -W / 2, top - 30 * u, font(p, 900, 54 * u), p.textColor, 'left');
        ctx.globalAlpha /= eo3(win(T, 0, 0.4)) || 1;
      }
      const gap = 28 * u, bw = (W - gap * (n - 1)) / n, base = top + 60 * u + H;
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(-W / 2, base, W * eo3(win(T, 0, 0.5)), 3 * u);
      vals.forEach((v, i) => {
        const k = eo3(win(T, 0.3 + i * 0.18, 1.1 + i * 0.18));
        const bh = (Math.abs(v) / max) * H * k;
        const x = -W / 2 + i * (bw + gap);
        ctx.beginPath();
        roundRect(ctx, x, base - bh, bw, bh, Math.min(14 * u, bw / 2, bh / 2));
        ctx.fillStyle = i === n - 1 && p.highlight ? p.highlight : p.color;
        ctx.fill();
        if (p.showValues && k > 0.05) label(ctx, `${formatNumber(v * k, Number.isInteger(v) ? 0 : 1, true)}${p.suffix || ''}`, x + bw / 2, base - bh - 28 * u, font(p, 800, 34 * u), p.textColor);
        if (labs[i]) label(ctx, labs[i], x + bw / 2, base + 36 * u, font(p, 600, 30 * u), p.textColor);
      });
      return { w: W + 40 * u, h: 600 * u };
    },
  },
  {
    id: 'timer', name: 'Countdown ring', group: 'Data', dur: 5, box: [360, 360],
    defaults: { from: 5, color: '#ff6b35', track: 'rgba(255,255,255,0.18)', textColor: '#ffffff', thickness: 22, size: 150, font: 'Montserrat' },
    params: [['from', 'range', 'Seconds', { min: 1, max: 60, step: 1, hint: 'Counts down over the clip length' }], ['color', 'color', 'Ring'], ['track', 'color', 'Track'], ['textColor', 'color', 'Number'], ['thickness', 'range', 'Thickness', { min: 4, max: 60, step: 1 }], ['size', 'range', 'Size', { min: 60, max: 500, step: 1 }], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const R = p.size * u;
      const k = clamp01(T / D);
      const left = Math.max(0, Math.ceil((p.from || 5) * (1 - k) - 1e-6));
      const sub = ((p.from || 5) * k) % 1;
      ctx.lineCap = 'round';
      ctx.lineWidth = p.thickness * u;
      ctx.strokeStyle = p.track;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k));
      if (k < 1) ctx.stroke();
      const pop = 1 + 0.18 * (1 - eo3(clamp01(sub * 4)));
      ctx.save();
      ctx.scale(pop, pop);
      label(ctx, String(left), 0, 4 * u, font(p, 900, R * 0.95), p.textColor);
      ctx.restore();
      return { w: R * 2 + p.thickness * u * 2, h: R * 2 + p.thickness * u * 2 };
    },
  },
  {
    id: 'checklist', name: 'Checklist', group: 'Data', hot: true, dur: 5, box: [760, 420],
    defaults: { items: 'Plan the trip\nBook the flights\nPack the bags', color: '#ffffff', accent: '#30d158', gap: 0.7, strike: false, font: 'Montserrat' },
    params: [['items', 'area', 'Items', { hint: 'One item per line' }], ['color', 'color', 'Text colour'], ['accent', 'color', 'Tick'], ['gap', 'range', 'Pace (s)', { min: 0.2, max: 3, step: 0.05 }], ['strike', 'toggle', 'Strike through'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const items = lines(p.items);
      const rowH = 110 * u, box = 64 * u;
      const H = items.length * rowH;
      const x0 = -340 * u;
      items.forEach((it, i) => {
        const at = 0.15 + i * (p.gap || 0.7);
        const k = eo3(win(T, at, at + 0.35));
        if (k <= 0) return;
        const y = -H / 2 + rowH * (i + 0.5);
        ctx.save();
        ctx.globalAlpha *= k;
        ctx.translate((1 - k) * -40 * u, 0);
        const ck = eio(win(T, at + 0.25, at + 0.55));
        ctx.lineWidth = 6 * u;
        ctx.strokeStyle = ck > 0 ? p.accent : p.color;
        ctx.beginPath();
        roundRect(ctx, x0, y - box / 2, box, box, 16 * u);
        if (ck > 0) {
          ctx.fillStyle = p.accent;
          ctx.globalAlpha *= ck;
          ctx.fill();
          ctx.globalAlpha /= ck;
        } else ctx.stroke();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 8 * u;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (ck > 0) checkMark(ctx, x0 + box / 2, y + 2 * u, box * 0.62, ck);
        const tw = label(ctx, it, x0 + box + 32 * u, y + 2 * u, font(p, 700, 50 * u), p.color, 'left');
        if (p.strike && ck > 0) {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 5 * u;
          ctx.globalAlpha *= 0.8;
          ctx.beginPath();
          ctx.moveTo(x0 + box + 28 * u, y + 2 * u);
          ctx.lineTo(x0 + box + 28 * u + (tw + 8 * u) * ck, y + 2 * u);
          ctx.stroke();
        }
        ctx.restore();
      });
      return { w: 760 * u, h: Math.max(H, rowH) };
    },
  },
  {
    id: 'rating', name: 'Star rating', group: 'Data', dur: 3.5, box: [660, 200],
    defaults: { rating: 4.5, color: '#ffcc00', empty: 'rgba(255,255,255,0.25)', textColor: '#ffffff', showValue: true, font: 'Montserrat' },
    params: [['rating', 'range', 'Rating', { min: 0, max: 5, step: 0.1 }], ['color', 'color', 'Stars'], ['empty', 'color', 'Empty'], ['textColor', 'color', 'Text colour'], ['showValue', 'toggle', 'Show value'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const r = 50 * u, gap = 118 * u;
      const total = gap * 4;
      for (let i = 0; i < 5; i++) {
        const k = backOut(win(T, 0.1 + i * 0.12, 0.45 + i * 0.12));
        const x = -total / 2 + i * gap;
        ctx.save();
        ctx.translate(x, -14 * u);
        ctx.scale(k, k);
        ctx.rotate((1 - eo3(win(T, 0.1 + i * 0.12, 0.45 + i * 0.12))) * -0.8);
        star(ctx, r, 0.48);
        ctx.fillStyle = p.empty;
        ctx.fill();
        const fill = clamp01((p.rating ?? 4.5) - i) * eo3(win(T, 0.5 + i * 0.12, 0.8 + i * 0.12));
        if (fill > 0) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = p.color;
          ctx.fillRect(-r, -r, r * 2 * fill, r * 2);
          ctx.restore();
        }
        ctx.restore();
      }
      if (p.showValue) {
        ctx.globalAlpha *= eo3(win(T, 1, 1.4));
        label(ctx, `${(p.rating ?? 4.5).toFixed(1)} / 5`, 0, 72 * u, font(p, 800, 40 * u), p.textColor);
      }
      return { w: total + r * 2.4, h: 200 * u };
    },
  },

  // ---- titles & places ----
  {
    id: 'lowerThird', name: 'Modern lower third', group: 'Titles', hot: true, dur: 5, box: [900, 240],
    defaults: { name: 'Jane Cooper', title: 'Travel creator', accent: '#ff6b35', bg: 'rgba(15,15,18,0.85)', textColor: '#ffffff', font: 'Montserrat' },
    params: [['name', 'text', 'Name'], ['title', 'text', 'Title'], ['accent', 'color', 'Accent'], ['bg', 'color', 'Panel'], ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    ownExit: true,
    draw(ctx, p, T, D, u) {
      const out = eio(win(T, D - 0.55, D));
      const k1 = eio(win(T, 0, 0.45)) * (1 - win(out, 0.5, 1));
      const k2 = eo3(win(T, 0.25, 0.8)) * (1 - win(out, 0, 0.6));
      const k3 = eo3(win(T, 0.45, 0.95)) * (1 - win(out, 0, 0.5));
      ctx.font = font(p, 900, 62 * u);
      const nw = ctx.measureText(p.name).width;
      ctx.font = font(p, 500, 36 * u);
      const tw = ctx.measureText(p.title).width;
      const w = Math.max(nw, tw) + 90 * u, h = 190 * u;
      const x0 = -w / 2;
      // accent bar, then the panel unrolls behind the text
      ctx.fillStyle = p.accent;
      ctx.fillRect(x0, -h / 2, 14 * u, h * k1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 14 * u, -h / 2, (w - 14 * u) * k2, h);
      ctx.clip();
      ctx.fillStyle = p.bg;
      ctx.fillRect(x0 + 14 * u, -h / 2, w - 14 * u, h);
      label(ctx, p.name, x0 + 44 * u - (1 - k2) * 60 * u, -26 * u, font(p, 900, 62 * u), p.textColor, 'left');
      ctx.globalAlpha *= k3;
      label(ctx, p.title, x0 + 44 * u - (1 - k3) * 40 * u, 44 * u, font(p, 500, 36 * u), p.accent, 'left');
      ctx.restore();
      return { w, h };
    },
  },
  {
    id: 'location', name: 'Location pin', group: 'Titles', hot: true, dur: 4, box: [700, 320],
    defaults: { place: 'Paris, France', accent: '#ff3b30', bg: '#ffffff', textColor: '#111111', font: 'Montserrat' },
    params: [['place', 'text', 'Place'], ['accent', 'color', 'Pin'], ['bg', 'color', 'Label'], ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const s = 130 * u;
      const drop = win(T, 0, 0.55);
      const fall = (1 - eo3(drop)) * -260 * u;
      const squash = 1 + 0.12 * Math.sin(Math.PI * win(T, 0.45, 0.7));
      ctx.font = font(p, 800, 46 * u);
      const tw = ctx.measureText(p.place).width + 56 * u;
      const total = s * 0.8 + 20 * u + tw;
      const px = -total / 2 + s * 0.4;
      // ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(px, 40 * u, s * 0.28 * (0.4 + 0.6 * eo3(drop)), 10 * u, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(px, 40 * u + fall);
      ctx.scale(1 / squash, squash > 1 ? 2 - squash : 1);
      ctx.globalAlpha *= clamp01(drop * 4);
      shadow(ctx, u, 16);
      drawPin(ctx, s, p.accent);
      noShadow(ctx);
      ctx.restore();
      const lk = eo3(win(T, 0.6, 1.05));
      if (lk > 0) {
        const bh = 84 * u, bx = px + s * 0.4 + 20 * u, by = -s * 0.55 - bh / 2 + 40 * u;
        ctx.save();
        ctx.beginPath();
        ctx.rect(bx, by - 10 * u, tw * lk, bh + 20 * u);
        ctx.clip();
        shadow(ctx, u, 18);
        pill(ctx, bx, by, tw, bh, bh / 2, p.bg);
        noShadow(ctx);
        label(ctx, p.place, bx + tw / 2, by + bh / 2 + 2 * u, font(p, 800, 46 * u), p.textColor);
        ctx.restore();
      }
      return { w: total, h: 300 * u };
    },
  },
  {
    id: 'badge', name: 'Sale badge', group: 'Titles', dur: 4, box: [400, 400],
    defaults: { text: 'SALE\n50% OFF', color: '#ff3b30', textColor: '#ffffff', spin: true, font: 'Montserrat' },
    params: [['text', 'area', 'Text'], ['color', 'color', 'Badge'], ['textColor', 'color', 'Text colour'], ['spin', 'toggle', 'Slow spin'], ['font', 'font', 'Font']],
    draw(ctx, p, T, D, u) {
      const R = 170 * u;
      const k = elasticOut(win(T, 0, 0.9));
      ctx.save();
      ctx.scale(k, k);
      ctx.save();
      ctx.rotate(p.spin ? T * 0.5 : 0);
      shadow(ctx, u, 24);
      star(ctx, R, 0.84, 16);
      ctx.fillStyle = p.color;
      ctx.fill();
      noShadow(ctx);
      ctx.restore();
      ctx.rotate(-0.18);
      const ls = lines(p.text);
      const fs = (ls.length > 1 ? 54 : 76) * u;
      ls.forEach((l, i) => label(ctx, l, 0, (i - (ls.length - 1) / 2) * fs * 1.05 + 4 * u, font(p, 900, fs), p.textColor));
      ctx.restore();
      return { w: R * 2, h: R * 2 };
    },
  },
  {
    id: 'rec', name: 'Camcorder REC', group: 'Titles', hot: true, full: true, dur: 8,
    defaults: { label: 'REC', color: '#ff3b30', textColor: '#ffffff', timecode: true, battery: true, corners: true, font: 'Inter' },
    params: [['label', 'text', 'Label'], ['color', 'color', 'Dot'], ['textColor', 'color', 'Text & frame'], ['timecode', 'toggle', 'Timecode'], ['battery', 'toggle', 'Battery'], ['corners', 'toggle', 'Corner marks'], ['font', 'font', 'Font']],
    ownExit: true,
    draw(ctx, p, T, D, u, W, H) {
      const m = Math.min(W, H) * 0.06;
      const s = Math.min(W, H) / 1080;
      ctx.strokeStyle = p.textColor;
      ctx.fillStyle = p.textColor;
      ctx.lineWidth = 6 * s;
      if (p.corners) {
        const L = Math.min(W, H) * 0.08;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const x = sx * (W / 2 - m), y = sy * (H / 2 - m);
          ctx.beginPath();
          ctx.moveTo(x, y - sy * L);
          ctx.lineTo(x, y);
          ctx.lineTo(x - sx * L, y);
          ctx.stroke();
        }
      }
      const fs = 44 * s;
      const top = -H / 2 + m + 50 * s;
      if (Math.floor(T * 1.4) % 2 === 0) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(-W / 2 + m + 50 * s, top, 18 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      label(ctx, p.label, -W / 2 + m + 84 * s, top + 2 * s, font(p, 700, fs), p.textColor, 'left');
      if (p.timecode) {
        const tt = Math.floor(T);
        const tc = `00:${String(Math.floor(tt / 60)).padStart(2, '0')}:${String(tt % 60).padStart(2, '0')}:${String(Math.floor((T % 1) * 30)).padStart(2, '0')}`;
        label(ctx, tc, 0, H / 2 - m - 50 * s, font(p, 600, fs * 0.9), p.textColor);
      }
      if (p.battery) {
        const bw = 90 * s, bh = 42 * s, bx = W / 2 - m - 50 * s - bw, by = top - bh / 2;
        ctx.strokeStyle = p.textColor;
        ctx.lineWidth = 4 * s;
        ctx.strokeRect(bx, by, bw, bh);
        ctx.fillStyle = p.textColor;
        ctx.fillRect(bx + bw, by + bh * 0.3, 7 * s, bh * 0.4);
        for (let i = 0; i < 3; i++) ctx.fillRect(bx + 7 * s + i * (bw - 10 * s) / 3, by + 7 * s, (bw - 20 * s) / 3 - 2 * s, bh - 14 * s);
      }
      return { w: W, h: H };
    },
  },
];

// ---- the map ---------------------------------------------------------------------------------

const MAP_STYLES = [['dark', 'Midnight'], ['light', 'Paper'], ['satellite', 'Ocean'], ['vintage', 'Vintage'], ['neon', 'Neon'], ['dots', 'Dotted']];
const MAP_GRAPHIC = {
  id: 'map', name: 'Map route', group: 'Maps', full: true, dur: 7, map: true,
  defaults: MAP_DEFAULTS,
  // the inspector draws its own editor for stops (MapEditor); these are the rest of the controls
  params: [
    ['projection', 'select', 'View', { options: [['flat', 'Flat map'], ['globe', '3D globe']] }],
    ['style', 'select', 'Map style', { options: MAP_STYLES }],
    ['camera', 'select', 'Camera', { options: [['cinematic', 'Cinematic (zoom in → out → in)'], ['follow', 'Follow the route'], ['fit', 'Whole route'], ['zoomIn', 'Zoom into the place']] }],
    ['vehicle', 'select', 'Vehicle', { options: [['plane', 'Plane ✈'], ['car', 'Car'], ['train', 'Train'], ['ship', 'Ship'], ['dot', 'Glowing dot'], ['none', 'None']] }],
    ['routeColor', 'color', 'Route'],
    ['routeStyle', 'select', 'Line', { options: [['solid', 'Solid'], ['dashed', 'Dashed'], ['dots', 'Dotted']] }],
    ['routeWidth', 'range', 'Line width', { min: 1, max: 24, step: 0.5 }],
    ['curve', 'range', 'Arc', { min: 0, max: 0.8, step: 0.01 }],
    ['pinColor', 'color', 'Pins'],
    ['labels', 'toggle', 'Place names'],
    ['distance', 'toggle', 'Distance counter'],
    ['units', 'select', 'Units', { options: [['km', 'Kilometres'], ['mi', 'Miles']] }],
    ['highlight', 'text', 'Highlight countries', { hint: 'Comma-separated country names, e.g. India, France, Japan (flat map only)' }],
    ['highlightColor', 'color', 'Highlight'],
    ['borders', 'toggle', 'Country borders'],
    ['frame', 'select', 'Frame', { options: [['full', 'Full screen'], ['card', 'Rounded card']] }],
    ['start', 'range', 'Route starts', { min: 0, max: 0.8, step: 0.01, hint: 'Fraction of the clip before the line starts drawing' }],
    ['end', 'range', 'Route ends', { min: 0.2, max: 1, step: 0.01, hint: 'Fraction of the clip when the line arrives' }],
    ['font', 'font', 'Font'],
  ],
  draw: (ctx, p, T, D, u, W, H) => drawMap(ctx, p, T, D, u, W, H),
  ownExit: true,
};
GRAPHICS.push(MAP_GRAPHIC);

const REGION_GRAPHIC = {
  id: 'region', name: 'Region highlight', group: 'Maps', full: true, dur: 7, map: true, region: true,
  defaults: REGION_DEFAULTS,
  // the inspector draws its own editor for the highlights (RegionEditor); these are the rest
  params: [
    ['style', 'select', 'Map style', { options: MAP_STYLES }],
    ['camera', 'select', 'Camera', { options: [['zoomIn', 'Zoom in from the world'], ['tour', 'Tour: one region after another'], ['fit', 'Frame all (slow push-in)'], ['static', 'Still']] }],
    ['zoom', 'range', 'Zoom', { min: 0.3, max: 3, step: 0.01, hint: 'Tighter or looser framing around the regions' }],
    ['dim', 'range', 'Dim the rest', { min: 0, max: 0.9, step: 0.01 }],
    ['fillOpacity', 'range', 'Fill opacity', { min: 0, max: 1, step: 0.01 }],
    ['lift', 'range', '3D lift', { min: 0, max: 60, step: 1, hint: 'How far the region pops up off the map' }],
    ['outline', 'toggle', 'Outline'],
    ['outlineColor', 'color', 'Outline colour'],
    ['outlineWidth', 'range', 'Outline width', { min: 0, max: 14, step: 0.5 }],
    ['glow', 'toggle', 'Outline glow'],
    ['pulse', 'toggle', 'Pulse on cities'],
    ['labelStyle', 'select', 'Labels', { options: [['pill', 'Pill'], ['big', 'Big text'], ['none', 'None']] }],
    ['textColor', 'color', 'Text colour'],
    ['title', 'text', 'Title'],
    ['subtitle', 'text', 'Subtitle'],
    ['titlePos', 'select', 'Title position', { options: [['top', 'Top'], ['bottom', 'Bottom']] }],
    ['reveal', 'range', 'First reveal', { min: 0, max: 6, step: 0.05, suffix: 's' }],
    ['stagger', 'range', 'Gap between', { min: 0, max: 4, step: 0.05, suffix: 's' }],
    ['drawTime', 'range', 'Draw time', { min: 0.2, max: 4, step: 0.05, suffix: 's' }],
    ['borders', 'toggle', 'Country borders'],
    ['frame', 'select', 'Frame', { options: [['full', 'Full screen'], ['card', 'Rounded card']] }],
    ['font', 'font', 'Font'],
  ],
  draw: (ctx, p, T, D, u, W, H) => drawRegionMap(ctx, p, T, D, u, W, H),
  ownExit: true,
};
GRAPHICS.push(REGION_GRAPHIC, ...SAAS_GRAPHICS, ...SOCIAL_GRAPHICS);
// the older ones have their place in the Social tab too
for (const [id, sub] of Object.entries({ subscribe: 'subscribe', follow: 'follow', like: 'like', notification: 'messages', chat: 'messages', swipe: 'actions' })) GRAPHICS.find((g) => g.id === id).sub = sub;

export const MOTION = GRAPHICS;
export const MOTION_BY_ID = Object.fromEntries(GRAPHICS.map((g) => [g.id, g]));
export const MOTION_GROUPS = [['Product', 'Product & UI'], ['Annotate', 'Highlight & annotate'], ['Data', 'Info & data'], ['Titles', 'Titles & places']];
export const MOTION_FONTS = FONT_FAMILIES;

/** Fresh fields for a new motion clip of `type` (plus overrides). */
export function motionFields(type, overrides = {}) {
  const g = MOTION_BY_ID[type];
  if (!g) throw new Error(`Unknown motion graphic: ${type}`);
  const motion = { type, ...structuredClone(g.defaults), ...structuredClone(overrides) };
  return { name: overrides.name || g.name, duration: overrides.duration || g.dur, motion };
}

/** Draw a motion clip at local time t. Returns the size of its box. */
export function drawMotion(ctx, m, t, dur, u, W, H) {
  const g = MOTION_BY_ID[m?.type];
  if (!g) return null;
  const p = { ...g.defaults, ...m };
  const T = t + (m.t0 || 0);
  const D = Math.max(0.05, m.len || dur);
  ctx.save();
  // a short fade out at the end, for graphics without their own way out
  if (!g.ownExit) {
    const k = clamp01((D - T) / 0.3);
    if (k < 1) {
      ctx.globalAlpha *= k;
      const s = 0.94 + 0.06 * k;
      ctx.scale(s, s);
    }
  }
  let size;
  try {
    size = g.draw(ctx, p, T, D, u, W, H);
  } finally {
    ctx.restore();
  }
  return size;
}

/** The fonts a motion clip draws with, for preloading (engine/assets.js). */
export function motionFonts(m) {
  const g = MOTION_BY_ID[m?.type];
  if (!g) return [];
  const family = m.font || g.defaults.font;
  return family ? [400, 500, 600, 700, 800, 900].map((w) => `${w} 40px "${family}"`) : [];
}

/** The picture inside a graphic: a promise while it still loads. */
export const motionPhoto = (m) => loadPhoto(m?.photo);

/** Thumbnail for the sidebar: the graphic fitted into a w x h canvas at time t. */
export function drawMotionThumb(ctx, type, overrides, t, w, h) {
  const g = MOTION_BY_ID[type];
  if (!g) return;
  const m = { type, ...g.defaults, ...overrides };
  ctx.save();
  ctx.translate(w / 2, h / 2);
  if (g.full) {
    if (!g.map) sampleScene(ctx, w, h);
    drawMotion(ctx, m, t, overrides?.duration || g.dur, h / 1080, w, h);
  } else {
    const [bw, bh] = g.box || [500, 300];
    const u = Math.min((w * 0.86) / bw, (h * 0.8) / bh);
    drawMotion(ctx, m, t, overrides?.duration || g.dur, u, w, h);
  }
  ctx.restore();
}

export { sampleScene };
