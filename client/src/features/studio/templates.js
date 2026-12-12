/*
 * Project templates (whole timelines with drop-in placeholders) and title templates (styled
 * text blocks added to the current project).
 */
import { clipsOnTrack, mainTrack, makeClip, makeTrack, newProject, uid } from './model';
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

export const PROJECT_TEMPLATES = [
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
  const groups = {};
  for (const c of copy.clips) {
    c.id = uid('c_');
    c.trackId = trackIds[c.trackId] || c.trackId;
    if (c.groupId) c.groupId = groups[c.groupId] ||= uid('g_');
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
  return { id: uid('tpl_'), name: name || `${doc.name} template`, createdAt: Date.now(), aspect: doc.settings.aspect, doc: tpl };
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
];

export { clipsOnTrack };
