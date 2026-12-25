// The plan becomes an ordinary Studio project. Pure: no network, no database, the same plan gives the
// same video. Everything it makes is what a person would make in the Studio (clips on the main track,
// titles and cards above it, captions of the transcript), so everything can be changed there.
//
// Music and effects are made by a browser after the project is saved (runner.js): this only says
// which ones, where (`sound`).
import { DEFAULT_STYLE, findTemplate, withoutFraming } from '@framity/shared';
import { styleOf, percentOff, priceText } from '@framity/shared/studio/aiEditor';
import { FONT_FAMILIES, MUSIC, TRANSITIONS } from '@framity/shared/studio/catalog';
import { clipEnd, frameSize, mainTrack, makeClip, makeTrack, newProject } from '@framity/shared/studio/model';
import { setTransition } from '@framity/shared/studio/ops';
import { SCENE_THEMES, makeScene } from '@framity/shared/studio/saasScenes';
import { photoFor } from './cutouts.js';
import { share } from './facts.js';
import { fill } from './plan.js';

const KNOWN_CUTS = new Set((Array.isArray(TRANSITIONS) ? TRANSITIONS : Object.values(TRANSITIONS)).flat().map((t) => (Array.isArray(t) ? t[0] : t.id || t)));
const FILLERS = /^(um+|uh+|uhm+|erm*|hmm+|mm+|ah+|अं+|उम+|हम्म+)[.,…]*$/i;
const PAUSE = 0.45; // a longer silence between two words is cut
const n3 = (v) => Math.round(v * 1000) / 1000;
const DARK_TEXT = '#111111';
// these scenes say it on the screen already: captions there would only cover it
const WRITTEN = new Set(['product', 'products', 'offer', 'points', 'number', 'quote', 'compare', 'greeting', 'contact']);
const darker = (c, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;
const light = (c) => { const m = /^#?([0-9a-f]{6})/i.exec(c)?.[1]; return m ? [0, 2, 4].reduce((sum, i, k) => sum + parseInt(m.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0) > 150 : false; };

/** The parts of [from, to] in which something is said: no long pauses, no "um". */
export function spokenParts(file, from, to) {
  if (file.rough) return [[from, to]]; // word times that are only guessed must not be cut by
  const words = (file.segments || []).flatMap((s) => s.words || []).filter((w) => w.end > from + 0.02 && w.start < to - 0.02 && !FILLERS.test(w.word.trim()));
  if (!words.length) return [[from, to]];
  const parts = [];
  for (const w of words) {
    const a = Math.max(from, w.start - 0.08), b = Math.min(to, w.end + 0.14), last = parts.at(-1);
    if (last && w.start - last.end < PAUSE && !last.stop) Object.assign(last, { b: Math.max(last.b, b), end: w.end });
    else parts.push({ a: last ? Math.max(a, last.b) : a, b, end: w.end });
  }
  // a filler between two words close together still has to go
  const out = parts.map((p) => [p.a, p.b]).filter(([a, b]) => b - a >= 0.15);
  const joined = [];
  for (const p of out) {
    if (joined.length && p[0] - joined.at(-1)[1] < 0.12) joined.at(-1)[1] = p[1];
    else joined.push([...p]);
  }
  return joined.length ? joined : [[from, to]];
}

/** The part of a picture that fills the frame around the main thing, as a crop. Null: show all of it on a blurred copy. */
export function cropFor(file, frame, focus = { x: 0.5, y: 0.5 }, { always = false } = {}) {
  if (!file.width || !file.height) return always ? { l: 0, t: 0, r: 0, b: 0 } : null;
  const have = file.width / file.height, want = frame.width / frame.height;
  const keep = have > want ? want / have : have / want; // how much of it stays
  if (!always && keep < 0.72) return null;
  if (have > want) {
    const l = Math.min(1 - keep, Math.max(0, focus.x - keep / 2));
    return { l: n3(l), t: 0, r: n3(1 - keep - l), b: 0 };
  }
  const t = Math.min(1 - keep, Math.max(0, focus.y - keep / 2));
  return { l: 0, t: n3(t), r: 0, b: n3(1 - keep - t) };
}

/**
 * ctx: { files, prep, seen, media (id -> the project's media entry), options, brand: { accent, font, theme } }
 * voices: { [scene id]: { media, seconds } } the AI voice, made before.
 * cutouts: { [photo id]: { media, stands } } product photos without their background, for the cards.
 * Returns { doc, sound: { music, effects }, scenes: [{ id, start, duration }] }.
 */
export function buildVideo(plan, ctx, { id, voices = {}, cutouts = {}, name } = {}) {
  const style = styleOf(plan.style), { facts } = plan, brand = ctx.brand || {};
  const doc = newProject({ name: name || plan.title, aspect: ctx.options.shape, resolution: '1080p', fps: 30 });
  if (id) doc.id = id;
  doc.media = Object.values(ctx.media).map((m) => structuredClone(m));
  const frame = frameSize(doc.settings), tall = frame.height > frame.width * 1.1, W = (1080 * frame.width) / frame.height;
  const accent = /^#[0-9a-f]{6}$/i.test(brand.accent || '') ? brand.accent : style.accent;
  const font = FONT_FAMILIES.includes(brand.font) ? brand.font : style.font;
  const theme = SCENE_THEMES[brand.theme] ? brand.theme : style.theme;
  const files = new Map(ctx.files.map((f) => [f.id, { ...f, ...ctx.prep.find((p) => p.id === f.id), ...pickSeen(ctx.seen[f.id]) }]));
  const mediaOf = (fid) => doc.media.find((m) => m.id === fid);
  const look = { theme, accent, font };
  const main = mainTrack(doc), above = [];
  const own = ctx.files.find((f) => f.role === 'voice');
  const speaking = !!own || Object.keys(voices).length > 0;
  const captioned = new Map(); // media id -> segments, for what is heard
  const muted = []; // [media id, from, to]: shown without its sound
  const effects = [], scenes = [];
  const loud = style.id === 'promo' || style.id === 'reel' || style.id === 'catalogue' || style.id === 'beforeafter';
  const captions = plan.captions && (speaking || plan.scenes.some((s) => s.type === 'talk'));

  /** On a track above the footage that is free then; new tracks go on top. */
  const over = (clip, start) => {
    clip.start = n3(start);
    let track = above.find((t) => !doc.clips.some((c) => c.trackId === t.id && c.start < clipEnd(clip) - 1e-3 && clipEnd(c) > clip.start + 1e-3)
      // never under something that is already there at that time
      && !above.slice(above.indexOf(t) + 1).some((u) => doc.clips.some((c) => c.trackId === u.id && c.start < clipEnd(clip) - 1e-3 && clipEnd(c) > clip.start + 1e-3)));
    if (!track) {
      track = doc.tracks.filter((t) => t.type !== 'audio' && !t.main && !above.includes(t)).at(-1);
      if (!track) doc.tracks.unshift((track = makeTrack('video', { name: `Video ${above.length + 2}` })));
      above.push(track);
    }
    clip.trackId = track.id;
    doc.clips.push(clip);
    return clip;
  };
  // behind a title without a picture: the festive and luxury colours, else the accent, getting darker
  const backs = SCENE_THEMES[theme].bg2 ? [SCENE_THEMES[theme].bg2, SCENE_THEMES[theme].bg] : [accent, darker(accent, light(accent) ? 0.86 : 0.5)];
  let at = 0;
  const onMain = (clip) => {
    clip.trackId = main.id;
    clip.start = n3(at);
    clip.duration = n3(clip.duration);
    doc.clips.push(clip);
    at = n3(at + clip.duration);
    return clip;
  };
  const audioTrack = (label) => {
    let t = doc.tracks.find((x) => x.type === 'audio' && !doc.clips.some((c) => c.trackId === x.id));
    if (!t) doc.tracks.push((t = makeTrack('audio')));
    t.name = label;
    return t;
  };

  /** A video part or a photo that fills the frame, with a slow movement. */
  const picture = (file, { from = 0, seconds, moving = true, index = 0, whole, focus }) => {
    const video = file.kind === 'video';
    const clip = makeClip(video ? 'video' : 'image', { mediaId: file.id, name: mediaOf(file.id)?.name || file.name, duration: seconds, in: video ? n3(from) : 0 });
    const shot = file.shots?.find((s) => from >= s.from - 0.5 && from < s.to);
    const crop = whole ? null : cropFor(file, frame, focus || shot || file, { always: video });
    if (crop) Object.assign(clip, { crop, fit: 'cover' });
    else Object.assign(clip, { fit: 'contain', bgFill: { ...clip.bgFill, type: 'blur', blur: 40 } });
    if (style.grade) clip.color = { ...clip.color, filter: style.grade, filterIntensity: video ? 0.55 : 0.3 };
    if (moving) {
      const [a, b] = index % 2 ? [1.08, 1] : [1, 1.08];
      clip.keyframes.scale = [{ t: 0, v: a, ease: 'linear' }, { t: seconds, v: b, ease: 'linear' }];
    }
    return clip;
  };

  /** Footage for `seconds`: from its part, longer if the file has more, slower if not, then the next file. */
  const footage = (scene, seconds, index) => {
    const list = scene.files.map((f) => files.get(f)).filter(Boolean);
    let left = seconds;
    for (const [i, file] of list.entries()) {
      if (left < 0.05) break;
      const last = i === list.length - 1;
      const share_ = last ? left : Math.min(left, Math.max(0.8, seconds / list.length));
      if (file.kind !== 'video') { onMain(picture(file, { seconds: share_, index: index + i, focus: i ? undefined : scene.focus })); left -= share_; continue; }
      let from = i ? 0 : scene.from || 0;
      if (file.duration - from < share_) from = Math.max(0, file.duration - share_);
      const have = file.duration - from, speed = have >= share_ ? 1 : Math.max(0.6, have / share_);
      const long = Math.min(share_, have / speed);
      const clip = onMain(picture(file, { from, seconds: long, moving: file.movement === 'still' || long > 3, index, focus: i ? undefined : scene.focus }));
      clip.speed = n3(speed);
      hush(clip, file);
      left -= long;
      if (last && left > 0.05) { // nothing more to show: the last picture stays
        const still = onMain(picture(file, { from: Math.max(0, file.duration - 0.1), seconds: left, moving: false }));
        Object.assign(still, { freeze: true, audio: { ...still.audio, volume: 0 } });
        left = 0;
      }
    }
  };
  /** The sound of footage nobody listens to: quiet under music, gone under a voice. */
  const hush = (clip, file) => {
    if (!file.hasAudio) return;
    const spoken = (file.segments || []).some((s) => s.end > clip.in && s.start < clip.in + clip.duration * clip.speed);
    const volume = speaking || spoken ? 0 : plan.music === 'none' ? 1 : 0.25;
    clip.audio = { ...clip.audio, volume };
    if (!volume) muted.push([file.id, clip.in, clip.in + clip.duration * clip.speed]);
  };

  /** The room words get: { box: width, high: height }. Longer ones are made smaller to fit. */
  const room = (text, size) => {
    const box = Math.min(W * (tall ? 0.86 : 0.7), 1300), lines = Math.ceil(([...text].length * size * 0.56) / box);
    return { box: Math.round(box), high: Math.round(Math.min(420, Math.max(1, lines) * size * 1.25 + 40)) };
  };
  /** Words over a picture. hold: they stay at that side of their room ("bottom": the last line never moves). */
  const words = (text, { start, seconds, y, size, big = false, delay = 0, hold = 'middle', plain = false }) => {
    if (!text) return null;
    const { box, high } = room(text, size);
    const bar = loud && !big && !plain;
    const clip = makeClip('text', {
      name: text.slice(0, 30), duration: n3(seconds - delay),
      text: {
        content: text, font, weight: font === 'Anton' ? 400 : 800, size, align: 'center', vAlign: hold, lineHeight: 1.12, letterSpacing: 0,
        box: true, boxW: box, boxH: high, boxFit: 'shrink',
        color: bar ? (light(accent) ? DARK_TEXT : '#ffffff') : '#ffffff', shadow: !bar, shadowColor: 'rgba(0,0,0,0.75)', shadowBlur: 22,
        ...(bar ? { background: true, bgColor: accent, bgMode: 'fit', bgPadding: 16, bgRadius: 12, bgAnim: 'grow' } : {}),
        uppercase: ['reel'].includes(style.id),
        anim: { in: big ? (loud ? 'wordPop' : 'wordRise') : loud ? 'pop' : 'softBlur', out: seconds > 2 ? 'fade' : 'none', loop: 'none', inDuration: Math.min(0.6, seconds / 3), outDuration: 0.25 },
      },
    });
    clip.transform = { ...clip.transform, y: n3(y / 1080) };
    return over(clip, start + delay);
  };
  // (places: a picture that is not there keeps its place, so the others stay with their product)
  const card = (scene, type, content, seconds, media = [], places = false) => onMain(makeScene(doc, type, content, { ...look, duration: n3(seconds), media: places ? media : media.filter(Boolean), name: undefined }));
  const thing = (fid, extra) => { const m = mediaOf(fid); return m ? { ...m, ...extra } : null; };
  /** A photo for a product card: its cutout when there is one, and the plan wants it. */
  const onCard = (fid, scene) => { const c = plan.cutout !== false && !scene.original && cutouts[fid]; return (c && thing(c.media.id, { cut: true, stands: c.stands })) || thing(fid, { whole: true }); };
  const productContent = (p) => ({ name: p.name, text: p.line, price: priceText(p.price, p.currency) === `${p.currency}0` || !p.price ? '' : priceText(p.price, p.currency), was: p.was ? priceText(p.was, p.currency) : '', badge: percentOff(p.was, p.price) >= 5 ? `${percentOff(p.was, p.price)}% OFF` : '', button: '' });
  const logo = ctx.files.find((f) => f.role === 'logo' && !files.get(f.id)?.error)?.id;
  const best = Math.max(facts.offer.percent || 0, 0);
  const bestProduct = Math.max(0, ...facts.products.map((p) => percentOff(p.was, p.price)));

  // on the beat of the music, when nobody speaks
  const bpm = plan.music === 'own' ? files.get(ctx.files.find((f) => f.role === 'music')?.id)?.beat?.bpm : MUSIC.find(([k]) => k === plan.music)?.[2];
  const beat = bpm && !speaking && ['reel', 'catalogue', 'promo', 'festival'].includes(style.id) ? 60 / bpm : 0;
  const first = plan.music === 'own' ? files.get(ctx.files.find((f) => f.role === 'music')?.id)?.beat?.first || 0 : 0;
  const onBeat = (seconds) => {
    if (!beat) return seconds;
    const end = Math.max(1, Math.round((at + seconds - first) / beat)) * beat + first;
    return end - at >= 0.8 ? end - at : end - at + beat;
  };

  plan.scenes.forEach((scene, i) => {
    const start = at, voice = voices[scene.id];
    let seconds = scene.seconds;
    if (voice) seconds = Math.max(voice.seconds + 0.35, Math.min(seconds, voice.seconds + 1.2));
    else if (scene.voiceTo > scene.voiceFrom) seconds = scene.voiceTo - scene.voiceFrom;
    else if (scene.type !== 'talk') seconds = onBeat(seconds);
    const opening = i === 0 && plan.hooks[plan.hook] && ['title', 'clip'].includes(scene.type);
    const title = fill(opening && scene.type === 'title' ? (scene.titleEdited ? scene.title : plan.hooks[plan.hook]) : scene.title, facts), text = fill(scene.text, facts);
    const product = facts.products.find((p) => p.id === scene.product);

    if (scene.type === 'talk') {
      const file = files.get(scene.files[0]);
      const parts = spokenParts(file, scene.from, scene.to);
      parts.forEach(([a, b], k) => {
        const clip = picture(file, { from: a, seconds: b - a, moving: false, focus: scene.focus });
        // every other piece a little closer, so a cut looks meant
        if (k % 2) Object.assign(clip.transform, { scale: 1.1, y: 0.02 });
        clip.audio = { ...clip.audio, role: 'voice', enhance: true, fadeIn: 0.02, fadeOut: 0.03 };
        onMain(clip);
      });
      if (captions && file.segments?.length) captioned.set(file.id, file.segments);
      const total = at - start;
      for (const c of scene.cover || []) {
        const f = files.get(c.file), long = Math.min(c.seconds, total - c.at, f.kind === 'video' ? f.duration - c.from : Infinity);
        if (long < 0.6) continue;
        const clip = picture(f, { from: c.from, seconds: n3(long), index: i });
        clip.audio = { ...clip.audio, volume: 0 };
        if (f.kind === 'video') muted.push([f.id, clip.in, clip.in + long]);
        clip.fade = { in: 0.12, out: 0.12 };
        over(clip, start + c.at);
      }
      words(title, { start, seconds: Math.min(total, 3), y: tall ? -330 : -390, size: tall ? 52 : 64, delay: 0.15 });
    } else if (scene.type === 'title' || scene.type === 'clip') {
      if (scene.files.length) footage(scene, seconds, i);
      else {
        const clip = makeClip('color', { name: 'Background', duration: seconds, fill: { type: 'linear', angle: 135, center: [0.5, 0.5], stops: [{ pos: 0, color: backs[0] }, { pos: 1, color: backs[1] }] } });
        onMain(clip);
      }
      const big = scene.type === 'title', plainBack = !scene.files.length && light(backs[0]);
      // two texts share one middle: the title ends where the line under it begins, however long they are
      const both = title && text, sizes = [big ? (tall ? 86 : 120) : tall ? 52 : 64, tall ? 40 : 50];
      const [ht, hu] = [title ? room(title, sizes[0]).high : 0, text ? room(text, sizes[1]).high : 0];
      const middle = big ? -20 : tall ? -270 : -330, meet = middle + (ht - hu) / 2;
      const t = words(title, { start, seconds: at - start, y: both ? meet - ht / 2 : middle, size: sizes[0], big, hold: both ? 'bottom' : 'middle' });
      const u = words(text, { start, seconds: at - start, y: both ? meet + hu / 2 : middle, size: sizes[1], delay: 0.25, hold: both ? 'top' : 'middle', plain: !scene.files.length });
      if (plainBack) for (const c of [t, u]) if (c && !c.text.background) Object.assign(c.text, { color: DARK_TEXT, shadow: false });
      if (big && scene.files.length) { // the words must be readable on any picture
        const shade = makeClip('color', { name: 'Shade', duration: n3(at - start), fill: 'rgba(0,0,0,0.5)' });
        shade.start = start;
        const low = above[0], used = low && doc.clips.filter((c) => c.trackId === low.id && c.start < at - 1e-3 && clipEnd(c) > start + 1e-3);
        // under the words: swap places with what is on the lowest track
        over(shade, start);
        if (used?.length && shade.trackId !== low.id) {
          const upper = shade.trackId;
          if (!doc.clips.some((c) => c !== shade && c.trackId === upper && c.start < at - 1e-3 && clipEnd(c) > start + 1e-3)) { shade.trackId = low.id; used.forEach((c) => (c.trackId = upper)); }
        }
      }
    } else if (scene.type === 'product') {
      const photo = photoFor(product, scene, files);
      if (photo?.kind === 'video' && scene.files.length) { footage({ ...scene, files: [photo.id] }, seconds, i); words(product.name, { start, seconds: at - start, y: tall ? -300 : -360, size: tall ? 54 : 66 }); scene = { ...scene, tag: true, badge: true }; }
      else card(scene, 'product', productContent(product), seconds, [photo && onCard(photo.id, scene)]);
      effects.push({ sound: loud ? 'payment' : 'shimmer', time: start + 0.5, volume: 0.5 });
    } else if (scene.type === 'products') {
      const list = scene.products.map((p) => facts.products.find((x) => x.id === p)).filter(Boolean);
      card(scene, 'products', { title, items: list.map((p) => { const c = productContent(p); return { name: c.name, price: c.price, was: c.was }; }) }, seconds, list.map((p) => { const f = photoFor(p, null, files); return f ? onCard(f.id, scene) : null; }), true);
      list.slice(0, 4).forEach((_, k) => effects.push({ sound: 'pop', time: start + 0.25 + k * 0.13, volume: 0.35 }));
    } else if (scene.type === 'offer') {
      const percent = best || (/\{\w+\.off\}/.test(scene.title) && product ? percentOff(product.was, product.price) : 0) || (facts.products.length === 1 ? bestProduct : 0);
      const big = percent ? `${percent}% OFF` : title || fill(facts.offer.text, facts);
      card(scene, 'offer', { small: percent && title && !/%/.test(title) ? title : facts.occasion, big, text: text || (big === fill(facts.offer.text, facts) ? '' : fill(facts.offer.text, facts)), until: facts.offer.until && !`${big} ${title} ${text} ${fill(facts.offer.text, facts)}`.includes(facts.offer.until) ? facts.offer.until : '' }, seconds);
      effects.push({ sound: loud ? 'cinematicHit' : 'shimmer', time: start + 0.15, align: 'peak', volume: 0.5 });
    } else if (scene.type === 'points') {
      card(scene, 'features', { title, items: scene.items.map((x, k) => ({ icon: x.icon || String(k + 1), title: fill(x.title, facts), text: fill(x.text, facts) })) }, seconds);
      scene.items.slice(0, 4).forEach((_, k) => effects.push({ sound: 'pop', time: start + 0.3 + k * 0.13, volume: 0.3 }));
    } else if (scene.type === 'number') card(scene, 'number', { ...scene.number, label: title || text }, seconds);
    else if (scene.type === 'quote') card(scene, 'testimonial', { quote: text || title, name: text ? title : '', role: '' }, seconds, scene.files.map((f) => thing(f)));
    else if (scene.type === 'compare') card(scene, 'compare', { before: 'Before', after: 'After', title }, seconds, scene.files.slice(0, 2).map((f) => thing(f)));
    else if (scene.type === 'greeting') {
      card(scene, 'greeting', { small: '', title: title || facts.occasion, from: facts.shop || text }, seconds);
      effects.push({ sound: 'sparkle', time: start + 0.1, volume: 0.45 });
    } else if (scene.type === 'contact') card(scene, 'contact', { title: title || 'Order now', name: facts.shop, phone: facts.phone, whatsapp: facts.whatsapp, address: facts.address, url: facts.website, text: '' }, seconds, [logo && thing(logo)]);

    // on top of a clip: the price tag, and the badge
    const length = at - start, clipLike = ['clip', 'title', 'talk'].includes(scene.type) || (scene.type === 'product' && scene.tag && doc.clips.some((c) => c.start >= start - 1e-3 && c.kind === 'video'));
    if (product?.price && scene.tag && clipLike && length > 1.2) {
      const c = productContent(product), delay = Math.min(0.5, length / 4);
      const long = Math.min(length - delay, 3.5);
      over(makeScene(doc, 'price', { label: scene.type === 'product' ? '' : c.name, price: c.price, was: c.was }, { ...look, theme: 'dark', duration: n3(long), at: tall ? { x: 0, y: captions ? 60 : 190 } : undefined }), start + delay);
      if (scene.badge && c.badge) over(makeScene(doc, 'badge', { top: c.badge.split(' ')[0], bottom: 'OFF' }, { ...look, theme: 'dark', duration: n3(long) }), start + delay);
      effects.push({ sound: 'payment', time: start + delay, volume: 0.5 });
    }
    if (voice) {
      const clip = makeClip('audio', { mediaId: voice.media.id, name: voice.media.name, duration: n3(voice.seconds) });
      clip.audio = { ...clip.audio, role: 'voice' };
      clip.start = n3(start + 0.12);
      clip.trackId = (doc.tracks.find((t) => t.type === 'audio' && t.name === 'Voice') || audioTrack('Voice')).id;
      doc.clips.push(clip);
      if (captions && !(WRITTEN.has(scene.type) || (scene.type === 'title' && title))) {
        const list = fill(scene.say, facts).split(/\s+/).filter(Boolean);
        captioned.set(voice.media.id, [{ id: '0', start: 0.05, end: n3(voice.seconds - 0.05), text: list.join(' '), words: share(list, 0.05, voice.seconds - 0.05) }]);
      }
    }
    scenes.push({ id: scene.id, type: scene.type, start: n3(start), duration: n3(at - start) });
  });

  // the user's own voice, from the start to the end of what is said
  if (own && mediaOf(own.id)) {
    const file = files.get(own.id), clip = makeClip('audio', { mediaId: own.id, name: mediaOf(own.id).name, duration: n3(Math.min(at, file.duration)) });
    clip.audio = { ...clip.audio, role: 'voice', enhance: true };
    clip.trackId = audioTrack('Voice').id;
    doc.clips.push(clip);
    if (captions && file.segments?.length) {
      captioned.set(own.id, file.segments);
      for (const s of scenes) if (WRITTEN.has(s.type) || s.type === 'title') muted.push([own.id, s.start, s.start + s.duration]);
    }
  }
  const music = ctx.files.find((f) => f.role === 'music');
  if (plan.music === 'own' && music && mediaOf(music.id)) {
    const clip = makeClip('audio', { mediaId: music.id, name: mediaOf(music.id).name, duration: n3(Math.min(at, files.get(music.id).duration)) });
    clip.audio = { ...clip.audio, role: 'music', duck: true, volume: speaking || captioned.size ? 0.35 : 0.9, fadeOut: Math.min(1.5, clip.duration / 4) };
    clip.trackId = audioTrack('Music').id;
    doc.clips.push(clip);
  }

  // transitions between scenes, never inside one
  if (style.cuts.some(Boolean)) {
    scenes.slice(1).forEach((s, i) => {
      const type = style.cuts[i % style.cuts.length], clip = doc.clips.find((c) => c.trackId === main.id && Math.abs(c.start - s.start) < 0.01);
      if (!type || !KNOWN_CUTS.has(type) || !clip || s.duration < 1) return;
      setTransition(doc, clip.id, 'in', type, loud ? 0.35 : 0.6);
      if (loud) effects.push({ sound: i % 2 ? 'whooshSoft' : 'whooshFast', time: s.start, align: 'peak', volume: 0.4 });
    });
  }

  if (captions && captioned.size) setCaptions(doc, plan, style, captioned, muted, { tall });
  if (tall) doc.socialGuide = null;
  doc.markers = [];
  const quiet = ['cinematic', 'talking', 'voice', 'own'].includes(style.id);
  return {
    doc, scenes,
    sound: {
      music: MUSIC.some(([k]) => k === plan.music) && at >= 3 ? { style: plan.music, seconds: Math.min(180, at), volume: speaking || captioned.size ? 0.6 : 1 } : null,
      effects: quiet ? [] : tidyEffects(effects, at),
    },
  };
}

const pickSeen = (s) => (s ? { x: s.x ?? 0.5, y: s.y ?? 0.5, shots: s.shots, movement: s.movement } : { x: 0.5, y: 0.5 });

/** Not two at once, not one after another without a rest, and never past the end. */
function tidyEffects(list, end) {
  const out = [];
  for (const e of [...list].sort((a, b) => a.time - b.time)) {
    if (e.time > end - 0.2 || e.time < 0) continue;
    const last = out.at(-1);
    if (last && e.time - last.time < (e.sound === 'pop' && last.sound === 'pop' ? 0.1 : 0.35)) continue;
    out.push({ ...e, time: n3(e.time) });
  }
  return out.slice(0, 30);
}

function setCaptions(doc, plan, style, captioned, muted, { tall }) {
  const template = findTemplate(/^(hi|mr|ne)$/.test(plan.language) && !/^hi-/.test(style.captions) ? 'hindi-bold' : style.captions) || findTemplate('hormozi');
  const language = plan.language === 'hinglish' ? 'hi' : plan.language;
  const all = [...captioned].map(([mediaId, segments]) => ({
    mediaId, language, engine: 'studio', capflowProjectId: null,
    // words of a part that is shown without its sound are not heard, so they are not written either
    segments: structuredClone(segments).flatMap((s) => {
      const gone = muted.filter(([m, a, b]) => m === mediaId && s.start < b - 0.2 && s.end > a + 0.2);
      if (!gone.length) return [s];
      const left = (s.words || []).filter((w) => !gone.some(([, a, b]) => w.start < b - 0.05 && w.end > a + 0.05));
      return left.length ? [{ ...s, words: left, start: left[0].start, end: left.at(-1).end, text: left.map((w) => w.word).join(' ') }] : [];
    }),
  })).filter((t) => t.segments.length);
  if (!all.length) return;
  const [first, ...others] = all;
  doc.captions = {
    ...doc.captions, ...first, others, presetId: template.id, enabled: true,
    style: { ...DEFAULT_STYLE, ...withoutFraming(template.style), positionX: 50, positionY: tall ? 72 : 84 },
  };
}
