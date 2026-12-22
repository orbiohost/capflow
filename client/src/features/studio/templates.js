/*
 * Project templates (whole timelines with drop-in placeholders) and title templates (styled
 * text blocks added to the current project).
 */
import { aspectLabel, clipsOnTrack, mainTrack, makeClip, makeTrack, newProject, uid } from './model';
import { PROMO, makeScene } from '@framity/shared/studio/saasScenes';
import { templateStyle } from './captions';

/** Give a project template the look of a caption template (applies once captions are added). */
export function applyCaptionTemplate(doc, id) {
  const style = templateStyle(id);
  if (style) doc.captions = { ...doc.captions, style, presetId: id };
}

export const text = (content, fields = {}, textFields = {}) =>
  makeClip('text', { duration: 4, ...fields, text: { content, ...textFields, anim: { in: 'pop', out: 'fade', loop: 'none', inDuration: 0.5, outDuration: 0.4, ...(textFields.anim || {}) } } });

export const placeholder = (name, duration, fields = {}) => makeClip('placeholder', { name, duration, fit: 'cover', ...fields });

/** `layer`: 'main' (V1), 'overlay' (the lowest video track above V1) or 'text' (the top video track). */
export function put(doc, clip, layer, start) {
  const upper = doc.tracks.filter((t) => t.type === 'video' && !t.main);
  let track = layer === 'main' ? mainTrack(doc) : layer === 'text' ? upper[0] : upper[upper.length - 1];
  if (!track) {
    track = makeTrack('video', { name: `Video ${doc.tracks.filter((t) => t.type === 'video').length + 1}` });
    doc.tracks.unshift(track);
  }
  clip.trackId = track.id;
  clip.start = start;
  doc.clips.push(clip);
  return clip;
}

export function sequence(doc, clips, transition) {
  let t = 0;
  clips.forEach((c, i) => {
    put(doc, c, 'main', t);
    if (i > 0 && transition) c.transitionIn = { type: transition, duration: 0.6 };
    t += c.duration;
  });
  return t;
}

/** A whole product video: the ready-made scenes one after another. */
function promo(aspect) {
  const doc = newProject({ name: 'Product promo', aspect });
  sequence(doc, PROMO.map((id) => makeScene(doc, id, {}, { theme: ['hero', 'cta'].includes(id) ? 'color' : 'light' })), 'dissolve');
  return doc;
}

export const PROJECT_TEMPLATES = [
  { id: 'saas-promo', name: 'SaaS promo', description: 'Opening, features, dashboard, a customer, pricing and a call to action. Change the words in the Inspector and drop your screen recording in.', aspect: '16:9', build: () => promo('16:9') },
  { id: 'saas-promo-vertical', name: 'SaaS promo (vertical)', description: 'The same product video for Reels, Shorts and TikTok.', aspect: '9:16', build: () => promo('9:16') },
  {
    id: 'reel-hook',
    name: 'Reel: 3-shot hook',
    description: 'Vertical reel with a hook title, punchy zoom transitions and bold captions.',
    aspect: '9:16',
    build() {
      const doc = newProject({ name: 'Reel', aspect: '9:16' });
      const end = sequence(doc, [placeholder('Hook shot', 3), placeholder('Main shot', 6), placeholder('Payoff shot', 4)], 'zoomIn');
      put(doc, text('WAIT FOR IT 👀', { duration: 3, transform: { x: 0, y: -0.3, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { font: 'Anton', weight: 400, size: 120, strokeWidth: 6, uppercase: true }), 'text', 0);
      put(doc, makeClip('sticker', { duration: 3, sticker: { type: 'emoji', value: '🔥', anim: 'bounce', size: 180 }, transform: { x: 0.3, y: 0.32, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }), 'text', end - 3);
      applyCaptionTemplate(doc, 'cr-beast-mode');
      return doc;
    },
  },
  {
    id: 'youtube-intro',
    name: 'YouTube intro',
    description: 'Animated channel title, burst shape and a subscribe button.',
    aspect: '16:9',
    build() {
      const doc = newProject({ name: 'YouTube intro', aspect: '16:9' });
      put(doc, makeClip('color', { duration: 6, fill: '#0f0f14', name: 'Background' }), 'main', 0);
      put(doc, makeClip('shape', { duration: 6, shape: { type: 'burst', fill: '#ff6b35', w: 620, h: 620, anim: 'spin' }, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.25, flipH: false, flipV: false } }), 'overlay', 0);
      put(doc, text('YOUR CHANNEL', { duration: 5.5, start: 0.3 }, { font: 'Bebas Neue', weight: 400, size: 190, letterSpacing: 8, anim: { in: 'letters', out: 'fade', inDuration: 1.1 } }), 'text', 0.3);
      put(doc, text('New videos every week', { duration: 4, transform: { x: 0, y: 0.17, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { size: 54, weight: 600, shadow: false, anim: { in: 'slideUp', out: 'fade' } }), 'text', 1.6);
      put(doc, makeClip('sticker', { duration: 2.5, sticker: { type: 'social', value: 'subscribe' }, transform: { x: 0, y: 0.32, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }), 'text', 3.5);
      put(doc, makeClip('overlay', { duration: 6, overlay: 'lightLeak', blend: 'screen', transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.6, flipH: false, flipV: false } }), 'overlay', 0);
      return doc;
    },
  },
  {
    id: 'slideshow',
    name: 'Photo slideshow',
    description: 'Five photos with slow pan & zoom and soft dissolves, plus a title.',
    aspect: '16:9',
    build() {
      const doc = newProject({ name: 'Slideshow', aspect: '16:9' });
      const shots = Array.from({ length: 5 }, (_, i) =>
        placeholder(`Photo ${i + 1}`, 4, { kenBurns: i % 2 ? { from: { scale: 1.2, x: 0.03, y: 0 }, to: { scale: 1, x: -0.03, y: 0 } } : { from: { scale: 1, x: 0, y: 0 }, to: { scale: 1.2, x: 0, y: -0.02 } } }),
      );
      sequence(doc, shots, 'dissolve');
      put(doc, text('Our memories', { duration: 3.5 }, { font: 'Great Vibes', weight: 400, size: 150, anim: { in: 'blur', out: 'fade', inDuration: 1 } }), 'text', 0.2);
      return doc;
    },
  },
  {
    id: 'slideshow-vertical',
    name: 'Story slideshow',
    description: 'Vertical photo story with slide transitions and stickers.',
    aspect: '9:16',
    build() {
      const doc = newProject({ name: 'Story', aspect: '9:16' });
      sequence(doc, Array.from({ length: 4 }, (_, i) => placeholder(`Photo ${i + 1}`, 3, { kenBurns: { from: { scale: 1.15, x: 0, y: 0 }, to: { scale: 1, x: 0, y: 0 } } })), 'slideLeft');
      put(doc, text('Weekend dump ✨', { duration: 3, transform: { x: 0, y: -0.33, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { font: 'Fredoka', weight: 700, size: 96, background: true, bgColor: '#ffffff', color: '#111111', shadow: false }), 'text', 0);
      return doc;
    },
  },
  {
    id: 'podcast-clip',
    name: 'Podcast clip',
    description: 'Vertical clip with a speaker video, headline bar and karaoke captions.',
    aspect: '9:16',
    build() {
      const doc = newProject({ name: 'Podcast clip', aspect: '9:16' });
      put(doc, placeholder('Speaker video', 20, { fit: 'cover' }), 'main', 0);
      put(doc, makeClip('shape', { duration: 20, shape: { type: 'roundRect', fill: '#ff3377', w: 900, h: 170 }, transform: { x: 0, y: -0.36, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }), 'overlay', 0);
      put(doc, text('THE BEST ADVICE I EVER GOT', { duration: 20, transform: { x: 0, y: -0.36, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { font: 'Montserrat', weight: 900, size: 54, shadow: false, anim: { in: 'fade', out: 'none' } }), 'text', 0);
      applyCaptionTemplate(doc, 'cr-podcast');
      return doc;
    },
  },
];

/** Give every id in a template document a fresh value. */
export function instantiate(doc, name) {
  const copy = structuredClone(doc);
  copy.id = uid('p_');
  copy.name = name || copy.name;
  copy.createdAt = copy.updatedAt = Date.now();
  const trackIds = {};
  for (const t of copy.tracks) {
    const n = uid('t_');
    trackIds[t.id] = n;
    t.id = n;
  }
  const groups = {}, ids = {};
  for (const c of copy.clips) {
    ids[c.id] = uid('c_');
    c.id = ids[c.id];
    c.trackId = trackIds[c.trackId] || c.trackId;
    if (c.groupId) c.groupId = groups[c.groupId] ||= uid('g_');
  }
  // what points at another layer still does
  for (const c of copy.clips) {
    if (c.parentId) c.parentId = ids[c.parentId] || null;
    if (c.matte?.id) c.matte = ids[c.matte.id] ? { ...c.matte, id: ids[c.matte.id] } : null;
    if (c.ik?.target) c.ik.target = ids[c.ik.target] || c.ik.target;
    if (c.flow?.order) c.flow.order = c.flow.order.map((id) => ids[id]).filter(Boolean);
  }
  return copy;
}

/** A user's project as a reusable template: media clips become placeholders. */
export function projectToTemplate(doc, name) {
  const tpl = structuredClone(doc);
  tpl.clips = tpl.clips
    .filter((c) => c.kind !== 'audio')
    .map((c) => (['video', 'image', 'gif'].includes(c.kind) ? { ...c, kind: 'placeholder', mediaId: null, name: c.name || 'Your media', in: 0 } : c));
  tpl.media = [];
  // the caption look is kept, the words belong to the old video
  tpl.captions = { ...tpl.captions, mediaId: null, segments: [], capflowProjectId: null };
  return { id: uid('tpl_'), name: name || `${doc.name} template`, createdAt: Date.now(), aspect: aspectLabel(doc.settings), doc: tpl };
}

/** A placeholder on an audio track: a slot for a sound (a reel template's trending audio). */
export const isAudioSlot = (doc, clip) => clip?.kind === 'placeholder' && doc.tracks.find((t) => t.id === clip.trackId)?.type === 'audio';

/** Drop a media item into a placeholder (or onto any clip, replacing its media). */
export function fillPlaceholder(doc, clipId, media) {
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip) return false;
  if (isAudioSlot(doc, clip)) {
    // a sound, or a video whose sound is wanted (a reel saved from a phone)
    if (!['audio', 'video'].includes(media.type)) return false;
    clip.kind = 'audio';
    clip.mediaId = media.id;
    clip.name = media.name;
    clip.in = 0;
    if (media.duration && media.duration < clip.duration) clip.duration = media.duration;
    return true;
  }
  if (!['video', 'image', 'gif'].includes(media.type)) return false;
  clip.kind = media.type;
  clip.mediaId = media.id;
  clip.name = media.name;
  clip.in = 0;
  if (media.type === 'video' && media.duration < clip.duration) clip.duration = media.duration;
  return true;
}

export const placeholdersOf = (doc) => doc.clips.filter((c) => c.kind === 'placeholder');

/** Title templates: groups of clips added at `time`. */
export const TITLE_TEMPLATES = [
  {
    id: 'lower-third',
    name: 'Lower third',
    build: () => [
      makeClip('shape', { duration: 5, shape: { type: 'rect', fill: '#ff6b35', w: 14, h: 150 }, transform: { x: -0.42, y: 0.32, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }),
      text('Jane Cooper', { duration: 5, transform: { x: -0.3, y: 0.3, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { size: 64, weight: 800, align: 'left', anim: { in: 'slideRight', out: 'slideLeft' } }),
      text('Product Designer', { duration: 5, transform: { x: -0.31, y: 0.36, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { size: 38, weight: 500, color: '#d4d4d8', align: 'left', anim: { in: 'slideRight', out: 'slideLeft', inDuration: 0.7 } }),
    ],
  },
  {
    id: 'big-intro',
    name: 'Big intro title',
    build: () => [text('EPISODE 01', { duration: 4 }, { font: 'Bebas Neue', weight: 400, size: 200, letterSpacing: 10, anim: { in: 'letters', out: 'blur', inDuration: 1 } })],
  },
  {
    id: 'quote',
    name: 'Quote',
    build: () => [text('“Stay hungry,\nstay foolish.”', { duration: 5 }, { font: 'Playfair Display', weight: 700, italic: true, size: 96, anim: { in: 'typewriter', out: 'fade', inDuration: 1.6 } })],
  },
  {
    id: 'news',
    name: 'Breaking news bar',
    build: () => [
      makeClip('shape', { duration: 6, shape: { type: 'rect', fill: '#d91a1a', w: 2400, h: 110 }, transform: { x: 0, y: 0.38, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }),
      text('BREAKING NEWS  •  Something big just happened', { duration: 6, transform: { x: 0, y: 0.38, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { size: 48, weight: 800, shadow: false, anim: { in: 'slideLeft', out: 'fade' } }),
    ],
  },
  {
    id: 'subtitle-box',
    name: 'Subtitle box',
    build: () => [text('Add your subtitle here', { duration: 4, transform: { x: 0, y: 0.36, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } }, { size: 52, weight: 600, background: true, shadow: false, anim: { in: 'fade', out: 'fade', inDuration: 0.2, outDuration: 0.2 } })],
  },
  {
    id: 'end-credits',
    name: 'End credits (scroll)',
    build: () => {
      const c = text('THANKS FOR WATCHING\n\nDirected by\nYour Name\n\nEdited by\nYour Name\n\nMusic\nFramity Library', { duration: 10 }, { size: 56, weight: 700, lineHeight: 1.4, shadow: false, anim: { in: 'none', out: 'none' } });
      c.keyframes = { y: [{ t: 0, v: 0.9, ease: 'linear' }, { t: 10, v: -0.9, ease: 'linear' }] };
      return [c];
    },
  },
  {
    id: 'countdown',
    name: 'Countdown 3-2-1',
    build: () => ['3', '2', '1'].map((n, i) => text(n, { duration: 1, start: i }, { font: 'Anton', weight: 400, size: 320, anim: { in: 'pop', out: 'fade', inDuration: 0.3, outDuration: 0.25 } })),
  },
  // ---- these fit 9:16, 1:1 and 16:9: every text is a shrink-to-fit box at most BOX_W wide
  {
    id: 'hook-fit',
    name: 'Two-line hook',
    build: () => [boxed('Stop scrolling!\nThis changes everything', -0.22, 260, { font: 'Poppins', weight: 800, size: 70, color: '#111111', background: true, bgMode: 'fit', bgColor: '#ffffff', bgPadding: 20, bgRadius: 16, bgAnim: 'grow', anim: { in: 'wordRise', inUnit: 'word', out: 'fade' } })],
  },
  {
    id: 'lower-third-hi',
    name: 'लोअर थर्ड',
    build: () => [
      boxed('राहुल शर्मा', 0.27, 110, { font: 'Mukta', weight: 700, size: 64, align: 'left', color: '#ffffff', background: true, bgMode: 'bars', bgColor: '#e11d48', bgPadding: 16, bgRadius: 6, anim: { in: 'lineSlide', inUnit: 'line', out: 'fade' } }, { duration: 5 }),
      boxed('फ़ूड ब्लॉगर • दिल्ली', 0.37, 80, { font: 'Mukta', weight: 600, size: 40, align: 'left', color: '#111111', background: true, bgMode: 'bars', bgColor: '#ffffff', bgPadding: 12, bgRadius: 6, anim: { in: 'lineSlide', inUnit: 'line', out: 'fade', inDuration: 0.7 } }, { duration: 5 }),
    ],
  },
  {
    id: 'quote-fit',
    name: 'Quote card',
    build: () => [boxed('“Small steps every day\nadd up to big results.”', 0, 320, { font: 'Playfair Display', weight: 700, italic: true, size: 64, color: '#1f1a14', background: true, bgMode: 'fit', bgColor: '#f5efe3', bgPadding: 24, bgRadius: 18, bgAnim: 'fade', anim: { in: 'softBlur', inUnit: 'word', inDuration: 1.2, out: 'fade' } }, { duration: 5 })],
  },
  {
    id: 'three-points',
    name: '3-point list',
    build: () => [boxed('1. Plan your shots\n2. Cut on the beat\n3. Add captions', 0, 380, { font: 'Montserrat', weight: 800, size: 58, align: 'left', lineHeight: 1.5, color: '#ffffff', background: true, bgMode: 'bars', bgGap: 14, bgColor: 'rgba(0,0,0,0.72)', bgPadding: 16, bgRadius: 10, bgAnim: 'grow', anim: { in: 'lineSlide', inUnit: 'line', inDuration: 1.2, out: 'fade' } }, { duration: 6 })],
  },
  {
    id: 'question-answer',
    name: 'Question and answer',
    build: () => [
      boxed('Can you edit a video\non your phone?', -0.18, 220, { font: 'Poppins', weight: 800, size: 60, color: '#ffffff', background: true, bgMode: 'fit', bgColor: '#2563eb', bgPadding: 18, bgRadius: 14, bgAnim: 'grow', anim: { in: 'wordPop', inUnit: 'word', out: 'fade' } }, { duration: 6 }),
      boxed('Yes, in five minutes.', 0.12, 140, { font: 'Poppins', weight: 700, size: 56, color: '#111111', background: true, bgMode: 'fit', bgColor: '#ffffff', bgPadding: 18, bgRadius: 14, bgAnim: 'pop', anim: { in: 'wordRise', inUnit: 'word', out: 'fade' } }, { duration: 4.5, start: 1.5 }),
    ],
  },
  {
    id: 'date-event',
    name: 'तारीख और कार्यक्रम',
    build: () => [
      boxed('15 अगस्त', -0.12, 200, { font: 'Khand', weight: 700, size: 150, color: '#ff9933', strokeColor: '#3b1d00', strokeWidth: 4, anim: { in: 'splitUpDown', inUnit: 'word', out: 'fade' } }, { duration: 5 }),
      boxed('स्वतंत्रता दिवस समारोह', 0.08, 120, { font: 'Mukta', weight: 700, size: 56, color: '#ffffff', background: true, bgMode: 'fit', bgColor: '#138808', bgPadding: 16, bgRadius: 12, bgAnim: 'grow', anim: { in: 'wordRise', inUnit: 'word', out: 'fade', inDuration: 0.8 } }, { duration: 4.5, start: 0.5 }),
    ],
  },
  {
    id: 'rashifal',
    name: 'राशिफल कार्ड',
    build: () => [
      boxed('आज का राशिफल', -0.1, 180, { font: 'Anek Devanagari', weight: 800, size: 110, color: '#ffd60a', strokeColor: '#2a0a4a', strokeWidth: 5, shadow: true, shadowColor: 'rgba(168,85,247,0.8)', shadowBlur: 30, anim: { in: 'wordPop', inUnit: 'word', out: 'fade' } }, { duration: 5 }),
      boxed('मेष • वृषभ • मिथुन', 0.1, 110, { font: 'Hind', weight: 600, size: 52, color: '#ffffff', background: true, bgMode: 'words', bgGap: 10, bgColor: '#7c3aed', bgPadding: 14, bgRadius: 10, bgAnim: 'pop', anim: { in: 'wordRise', inUnit: 'word', out: 'fade' } }, { duration: 4.5, start: 0.5 }),
    ],
  },
  {
    id: 'mantra',
    name: 'मंत्र और अर्थ',
    build: () => [
      boxed('ॐ नमः शिवाय', -0.08, 180, { font: 'Hind', weight: 700, size: 110, color: '#e0f2fe', shadow: true, shadowColor: 'rgba(56,189,248,0.85)', shadowBlur: 30, anim: { in: 'softBlur', inUnit: 'word', inDuration: 1.2, out: 'fade' } }, { duration: 6 }),
      boxed('I bow to Shiva, the auspicious one', 0.1, 110, { font: 'Playfair Display', weight: 700, italic: true, size: 40, color: '#f8fafc', shadow: true, shadowColor: 'rgba(0,0,0,0.6)', shadowBlur: 10, anim: { in: 'fade', inDuration: 1, out: 'fade' } }, { duration: 5, start: 1 }),
    ],
  },
  {
    id: 'cta-follow',
    name: 'Follow करें',
    build: () => [
      boxed('Follow करें 🙏', 0.18, 150, { font: 'Poppins', weight: 800, size: 80, color: '#ffffff', background: true, bgMode: 'fit', bgColor: '#e11d48', bgPadding: 20, bgRadius: 999, bgAnim: 'pop', anim: { in: 'wordBounce', inUnit: 'word', loop: 'pulse', out: 'fade' } }, { duration: 4 }),
      boxed('रोज़ नई वीडियो के लिए', 0.3, 90, { font: 'Mukta', weight: 600, size: 44, color: '#ffffff', shadow: true, shadowColor: 'rgba(0,0,0,0.7)', shadowBlur: 12, anim: { in: 'fade', out: 'fade' } }, { duration: 3.5, start: 0.5 }),
    ],
  },
  {
    id: 'chapter',
    name: 'Chapter title',
    build: () => [
      boxed('CHAPTER 2', -0.1, 80, { font: 'Inter', weight: 600, size: 36, letterSpacing: 10, color: '#d4d4d8', anim: { in: 'boxReveal', inUnit: 'line', out: 'fade' } }, { duration: 5 }),
      boxed('The Big Idea', 0.02, 160, { font: 'DM Serif Display', weight: 400, size: 110, color: '#ffffff', background: true, bgMode: 'underline', bgColor: '#f59e0b', bgPadding: 12, bgRadius: 4, bgAnim: 'grow', anim: { in: 'wordRise', inUnit: 'word', out: 'fade', inDuration: 0.8 } }, { duration: 4.6, start: 0.4 }),
    ],
  },
];

/** Width of every template text box: fits a 9:16 frame (607 units wide) with a margin. */
export const BOX_W = 540;

/** A template text in a shrink-to-fit box at height y (frame fraction), boxH units tall. */
function boxed(content, y, boxH, textFields, fields = {}) {
  return text(content, { duration: 4, transform: { x: 0, y, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false }, ...fields }, { box: true, boxW: BOX_W, boxH, boxFit: 'shrink', vAlign: 'middle', shadow: false, ...textFields });
}

export { clipsOnTrack };
