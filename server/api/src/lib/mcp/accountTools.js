// What the user has in their account, for AI assistants: brand kits, files in Storage and the reel
// templates. Without these an assistant could only ask for files the user has given us long ago.
// Everything is looked up by the user's own id: an id of somebody else's file finds nothing.
import crypto from 'node:crypto';
import path from 'node:path';
import { FONT_FAMILIES } from '@framity/shared/studio/catalog';
import { addToLibrary, eachClipList } from '@framity/shared/studio/comps';
import { remapMedia } from '@framity/shared/studio/copy';
import { makeClip, uid } from '@framity/shared/studio/model';
import { prisma } from '../../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { probeMedia } from '../media-probe.js';
import { assertStorageFor, currentUsage } from '../plans.js';
import { parseCopy, statsOf } from '../reelTemplates.js';
import { copyObject, deleteKeys, getObject, objectSize, userKey } from '../s3.js';
import { loadProject, parseJson } from '../studioProjects.js';
import { editLinked } from './compTools.js';
import { edit } from './edit.js';
import { BASE, P, num, obj, oneOf, placeLayer, projectId, round, str } from './helpers.js';
import { MEDIA_PLACE, checkPlace, mediaEntry, placeMedia, withRoom } from './mediaTools.js';
import { SHAPE_TOOLS } from './shapeTools.js';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';

const MB = 1024 * 1024;
const isSvg = (key) => path.extname(key).toLowerCase() === '.svg';
const SVG_MAX = 300_000;
const svgText = async (key) => {
  const got = await getObject(key);
  const text = await got.Body.transformToString();
  if (text.length > SVG_MAX) throw badRequest('This SVG drawing is too large to use as a shape. Use a PNG of it');
  return text;
};
const drawSvg = (doc, svg, a) => SHAPE_TOOLS.find((t) => t.name === 'add_shape').apply(doc, { svg, ...a });

/**
 * Files that are in S3 already become media of the project, without a second copy (StudioMedia rows
 * can share a file; lib/storage.js keysInUse knows). fn(doc) edits the project; if it fails, the rows go again.
 */
async function withRows(user, a, rows, fn) {
  const id = projectId(a), made = [];
  try {
    for (const r of rows) made.push(await prisma.studioMedia.create({ data: { userId: user.id, projectId: id, mediaId: r.mediaId, key: r.key, size: r.size } }));
    return await edit(user, a, (doc) => editLinked(doc, fn), { attempts: 8 });
  } catch (err) {
    for (const row of made) await prisma.studioMedia.delete({ where: { id: row.id } }).catch(() => {});
    throw err;
  }
}

// ---- brand kits ---

async function kitsOf(user) {
  const [kits, assets] = await Promise.all([
    prisma.brandKit.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } }),
    prisma.brandAsset.findMany({ where: { userId: user.id } }),
  ]);
  const byId = new Map(assets.map((x) => [x.id, x]));
  return kits.map((k) => {
    const d = parseJson(k.data, {}) || {};
    return { id: k.id, name: k.name, colors: d.colors || [], texts: d.texts || [], fonts: (d.fonts || []).map((f) => ({ ...f, asset: byId.get(f.assetId) })), logos: (d.logos || []).map((x) => byId.get(x)).filter(Boolean) };
  });
}
const NO_KIT = 'The user has no brand kit yet. They make one in Library, Brand kit. Ask them for their colours, or leave the look as it is.';

function pickKit(kits, asked) {
  if (!kits.length) throw badRequest(NO_KIT);
  if (!asked) return kits[0];
  const want = String(asked).trim().toLowerCase();
  const kit = kits.find((k) => k.id === asked) || kits.find((k) => k.name.toLowerCase() === want) || kits.find((k) => k.name.toLowerCase().includes(want));
  if (!kit) throw notFound(`No brand kit "${String(asked).slice(0, 60)}". There are: ${kits.map((k) => k.name).join(', ')}`);
  return kit;
}

const rgb = (hex) => (/^#[0-9a-f]{6}/i.test(hex || '') ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : null);
/** A colour one would call a colour: not white, black or grey. */
const strong = (hex) => { const c = rgb(hex); return !!c && Math.max(...c) - Math.min(...c) > 45; };
const bright = (hex) => { const [r, g, b] = rgb(hex) || [0, 0, 0]; return (r * 299 + g * 587 + b * 114) / 1000; };

/** Every place a clip keeps a plain colour in: [object, key]. */
function* coloursOf(c) {
  if (c.text) for (const k of ['color', 'bgColor', 'strokeColor']) if (typeof c.text[k] === 'string') yield [c.text, k];
  if (c.text?.words && typeof c.text.words === 'object') for (const w of Object.values(c.text.words)) if (typeof w?.color === 'string') yield [w, 'color'];
  if (c.shape) for (const k of ['fill', 'stroke', 'color', 'strokeColor']) if (typeof c.shape[k] === 'string') yield [c.shape, k];
  const params = c.motion?.params;
  if (params) for (const k of Object.keys(params)) if (typeof params[k] === 'string' && /^#[0-9a-f]{6}$/i.test(params[k])) yield [params, k];
}

const CORNERS = { 'top left': [-1, -1], 'top right': [1, -1], 'bottom left': [-1, 1], 'bottom right': [1, 1] };

const brandTools = [
  {
    name: 'get_brand_kit',
    title: 'Look at the brand kit',
    description: 'The user\'s brand kits: colours with their hex values, fonts for titles and text, logos, and texts such as the handle, website or phone. Use them when the user speaks of their brand, shop or logo. apply_brand_kit puts them on the video.',
    scope: 'read',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async (user) => {
      const kits = await kitsOf(user);
      if (!kits.length) return { kits: [], note: NO_KIT };
      return { kits: kits.map((k) => ({ kit: k.name, kit_id: k.id, colors: k.colors, fonts: k.fonts.map((f) => ({ font: f.family, for: f.role })), logos: k.logos.map((l) => l.name), texts: k.texts })) };
    },
  },
  {
    name: 'apply_brand_kit',
    title: 'Put the brand on the video',
    description: 'Gives the whole video the look of the user\'s brand kit in one step: the kit\'s fonts on all titles, its colours in place of the strong colours that are there (white, black and grey stay), and its logo in a corner. Say with fonts, colors and logo what should be left alone. Footage is not recoloured.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, kit: { type: 'string', description: 'Name or id, default: the first one' }, fonts: { type: 'boolean', description: 'Default true' }, colors: { type: 'boolean', description: 'Default true' },
      logo: { type: 'string', enum: [...Object.keys(CORNERS), 'none'], description: 'Where the logo goes, for the whole video. Default none' }, logo_name: { type: 'string', description: 'Which logo, default: the first' }, clip_ids: { type: 'array', items: { type: 'string' }, description: 'Only these clips (fonts and colours)' },
    }, ['project_id']),
    run: async (user, a) => {
      const id = projectId(a), kit = pickKit(await kitsOf(user), a.kit);
      await loadProject(user.id, id); // (not theirs: says so before anything is made)
      const corner = a.logo && a.logo !== 'none' ? oneOf(a.logo, Object.keys(CORNERS), 'logo') : null;
      const logo = corner && (a.logo_name ? kit.logos.find((l) => l.name.toLowerCase().includes(String(a.logo_name).toLowerCase())) : kit.logos[0]);
      if (corner && !logo) throw badRequest(kit.logos.length ? `No logo of that name. There are: ${kit.logos.map((l) => l.name).join(', ')}` : `The brand kit "${kit.name}" has no logo`);
      const usable = kit.fonts.filter((f) => f.kind !== 'custom' || f.asset);
      const heading = usable.find((f) => f.role === 'heading') || usable[0], body = usable.find((f) => f.role === 'body') || heading;
      const doFonts = a.fonts !== false && !!heading, colours = a.colors === false ? [] : kit.colors.map((c) => c.hex.slice(0, 7)).filter(strong);
      const rows = [], custom = new Map();
      if (doFonts) {
        for (const f of new Set([heading, body])) {
          if (f.kind !== 'custom') continue;
          const mediaId = uid('font_');
          custom.set(f.family, mediaId);
          rows.push({ mediaId, key: f.asset.key, size: f.asset.size });
        }
      }
      const svg = logo && isSvg(logo.key) ? await svgText(logo.key) : null, logoId = logo && !svg ? uid('m_') : null;
      if (logoId) rows.push({ mediaId: logoId, key: logo.key, size: logo.size });
      const only = Array.isArray(a.clip_ids) && a.clip_ids.length ? new Set(a.clip_ids) : null;
      return withRows(user, a, rows, (doc) => {
        const clips = [];
        eachClipList(doc, (list) => { for (const c of list) if (!only || only.has(c.id)) clips.push(c); });
        const out = { kit: kit.name, fonts: 0, colors: [] };
        if (doFonts) {
          doc.fonts ||= [];
          for (const f of new Set([heading, body])) {
            if (FONT_FAMILIES.includes(f.family) || doc.fonts.some((x) => x.family === f.family)) continue;
            doc.fonts.push(custom.has(f.family) ? { family: f.family, kind: 'custom', mediaId: custom.get(f.family) } : { family: f.family, kind: 'google' });
          }
          for (const c of clips) {
            const f = c.text ? ((c.text.size || 0) >= 60 ? heading : body) : null;
            if (f && c.text.font !== f.family) { c.text.font = f.family; out.fonts++; }
          }
        }
        if (colours.length) {
          // the colour used most becomes the first of the kit, the next one the second, and so on
          const uses = new Map();
          for (const c of clips) for (const [o, k] of coloursOf(c)) { const hex = o[k].slice(0, 7).toLowerCase(); if (strong(hex)) uses.set(hex, (uses.get(hex) || 0) + 1); }
          const map = new Map([...uses].sort((x, y) => y[1] - x[1]).map(([hex], i) => [hex, colours[i % colours.length]]));
          for (const c of clips) for (const [o, k] of coloursOf(c)) { const to = map.get(o[k].slice(0, 7).toLowerCase()); if (to) o[k] = to + o[k].slice(7); }
          out.colors = [...map].filter(([from, to]) => from !== to).map(([from, to]) => ({ from, to }));
          // words on a box that changed its colour have to stay readable
          for (const c of clips) if (c.text?.background && map.size && strong(c.text.bgColor) && Math.abs(bright(c.text.bgColor) - bright(c.text.color)) < 70) c.text.color = bright(c.text.bgColor) > 140 ? '#111111' : '#ffffff';
        }
        if (logo) {
          const [sx, sy] = CORNERS[corner], end = Math.max(1, ...doc.clips.map((c) => c.start + c.duration));
          const at = { start: 0, duration: end, transform: { x: sx * 0.38, y: sy * 0.4, scale: 0.16 } };
          if (svg) Object.assign(out, { logo: drawSvg(doc, svg, { ...at, name: 'Logo', transform: { ...at.transform, scale: 1 }, width: 200 }) });
          else {
            const media = mediaEntry({ id: logoId, name: logo.name }, { type: 'image', mime: logo.mime || 'image/png', size: logo.size, width: logo.width || 0, height: logo.height || 0, hasAudio: false });
            doc.media.push(media);
            out.logo = placeMedia(doc, media, { ...at, on_top: true });
          }
        }
        if (!out.fonts && !out.colors.length && !logo) return { ...out, unchanged: true, note: 'The video has this look already, or no titles and shapes to change' };
        return out;
      });
    },
  },
];

// ---- files in Storage ---

const TYPES = ['video', 'audio', 'image', 'gif', 'lottie'];
const storageTools = [
  {
    name: 'search_storage',
    title: 'Look for a file in Storage',
    description: 'Finds files the user keeps in Framity Storage: their own uploads, downloads, converted files and the files of their other projects. Newest first. Give words of the file or folder name, or nothing for the latest files. Put one in the project with add_storage_file.',
    scope: 'read',
    inputSchema: obj({ words: { type: 'string', description: 'Part of the file\'s or folder\'s name' }, type: { type: 'string', enum: TYPES } }),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const type = a.type === undefined ? undefined : oneOf(a.type, TYPES, 'type'), words = a.words ? str(a.words, 'words', 200).toLowerCase().split(/\s+/).filter(Boolean) : [];
      const [files, folders] = await Promise.all([
        prisma.storageFile.findMany({ where: { userId: user.id, ...(type ? { type } : {}) }, orderBy: { createdAt: 'desc' }, take: 3000, select: { id: true, name: true, type: true, size: true, duration: true, width: true, height: true, folderId: true } }),
        prisma.folder.findMany({ where: { userId: user.id }, select: { id: true, name: true } }),
      ]);
      const folder = new Map(folders.map((f) => [f.id, f.name]));
      const found = files.filter((f) => f.type !== 'other' && words.every((w) => `${f.name} ${folder.get(f.folderId) || ''}`.toLowerCase().includes(w)));
      return {
        files: found.slice(0, 25).map((f) => ({ file_id: f.id, name: f.name, type: f.type, folder: folder.get(f.folderId), size_mb: round(f.size / MB), ...(f.duration ? { duration: round(f.duration) } : {}), ...(f.width ? { width: f.width, height: f.height } : {}) })),
        ...(found.length > 25 ? { more: found.length - 25 } : {}), ...(found.length ? {} : { note: words.length ? 'No file has these words in its name. Try fewer words, or none for the latest files' : 'Storage is empty' }),
      };
    },
  },
  {
    name: 'add_storage_file',
    title: 'Use a file from Storage',
    description: 'Puts a file from the user\'s Framity Storage into the project, at once and without using more storage. With place it also goes on the timeline ({} = at the end of the main track).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, file_id: { type: 'string', description: 'From search_storage' }, place: { type: 'object', description: 'Also put it on the timeline', properties: MEDIA_PLACE, additionalProperties: false } }, ['project_id', 'file_id']),
    run: async (user, a) => {
      const id = projectId(a), file = await prisma.storageFile.findFirst({ where: { id: str(a.file_id, 'file_id', 80), userId: user.id } });
      if (!file) throw notFound('This file is not in the user\'s Storage. search_storage lists the files');
      const place = await checkPlace(user, id, a.place);
      if (isSvg(file.key)) {
        const svg = await svgText(file.key);
        return edit(user, a, (doc) => editLinked(doc, (d) => drawSvg(d, svg, { name: file.name, ...(place?.start !== undefined ? { start: place.start } : {}), ...(place?.duration !== undefined ? { duration: place.duration } : {}), ...(place?.transform ? { transform: place.transform } : {}) })));
      }
      if (!TYPES.includes(file.type)) throw badRequest('This kind of file can\'t be used in a video');
      let info = { type: file.type, mime: file.mime || undefined, size: file.size, width: file.width, height: file.height, duration: file.duration, hasAudio: file.type === 'audio' || file.type === 'video' };
      if (!file.duration && ['video', 'audio', 'gif', 'lottie'].includes(file.type)) {
        // its length was never read: look at the file itself
        info = await withRoom(user.id, async (dir) => {
          const at = path.join(dir, 'file');
          await pipeline((await getObject(file.key)).Body, fs.createWriteStream(at));
          return probeMedia(at);
        });
      }
      const mediaId = uid('m_');
      return withRows(user, a, [{ mediaId, key: file.key, size: file.size }], (doc) => {
        const media = mediaEntry({ id: mediaId, name: file.name }, info);
        doc.media.push(media);
        return { media_id: mediaId, name: file.name, type: info.type, ...(place ? placeMedia(doc, media, place) : { next: 'It is in the project\'s media. Put it on the timeline with add_media_clip.' }) };
      });
    },
  },
];

// ---- reel templates ---

const published = () => prisma.reelTemplate.findMany({ where: { status: 'published', published: { not: null } }, orderBy: { sortOrder: 'asc' } });
const templateTools = [
  {
    name: 'list_reel_templates',
    title: 'Look at the reel templates',
    description: 'Finished designs for reels and shorts made by Framity: what each is for, how long it is and how many clips or photos it needs. Use one with add_reel_template.',
    scope: 'read',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async () => {
      const rows = await published();
      return { templates: rows.map((t) => { const s = statsOf(parseCopy(t.published)?.doc); return { template_id: t.id, name: t.name, for: t.description, tag: t.tag || undefined, seconds: s.seconds, clips_needed: s.slots, shape: s.aspect }; }), ...(rows.length ? {} : { note: 'There are no templates at the moment' }) };
    },
  },
  {
    name: 'add_reel_template',
    title: 'Use a reel template',
    description: 'Puts a reel template into the project as one composition. It gives back its empty places and its words with their ids: fill the places with replace_media and change the words with update_clip, both with comp_id. Every example text has to be changed or removed.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, template_id: { type: 'string', description: 'From list_reel_templates' }, start: { type: 'number', description: 'Timeline seconds, default: after the last clip' } }, ['project_id', 'template_id']),
    run: async (user, a) => {
      projectId(a);
      const t = await prisma.reelTemplate.findUnique({ where: { id: str(a.template_id, 'template_id', 80) } }), copy = t?.status === 'published' ? parseCopy(t.published) : null;
      if (!copy) throw notFound('No such template. list_reel_templates lists them');
      if (a.start !== undefined) num(a.start, 'start', { min: 0 });
      await loadProject(user.id, projectId(a));
      // its files are copied: a template can be deleted by an admin, a user's video may not lose its pictures
      const files = Object.entries(copy.media), sizes = await Promise.all(files.map(([, key]) => objectSize(key)));
      if (sizes.some((s) => s === null)) throw new HttpError(409, 'A file of this template is missing. Use another one');
      if (files.length) { const { plan } = await currentUsage(user.id); await assertStorageFor(user.id, plan, sizes.reduce((x, y) => x + y, 0)); }
      const ids = Object.fromEntries(files.map(([mediaId]) => [mediaId, uid(mediaId.startsWith('font_') ? 'font_' : 'm_')]));
      const rows = files.map(([mediaId, key], i) => ({ mediaId: ids[mediaId], from: key, key: userKey(user.id, 'uploads', `studio_${crypto.randomUUID()}${path.extname(key)}`), size: sizes[i] }));
      try {
        for (const r of rows) await copyObject(r.from, r.key);
        return await withRows(user, a, rows, (doc) => {
          let json = JSON.stringify({ tracks: copy.doc.tracks, clips: copy.doc.clips, comps: copy.doc.comps || [], media: copy.doc.media || [], fonts: copy.doc.fonts || [] });
          for (const x of [...copy.doc.tracks, ...copy.doc.clips]) json = json.replaceAll(`"${x.id}"`, `"${uid(x.id.startsWith('c_') ? 'c_' : 't_')}"`);
          const own = remapMedia(JSON.parse(json), ids), seconds = Math.max(0.1, ...own.clips.map((c) => c.start + c.duration));
          doc.media.push(...own.media);
          doc.fonts = [...(doc.fonts || []), ...own.fonts.filter((f) => !(doc.fonts || []).some((x) => x.family === f.family))];
          doc.comps = [...(doc.comps || []), ...own.comps.filter((c) => !(doc.comps || []).some((x) => x.id === c.id))];
          const clip = makeClip('compound', { name: t.name, duration: seconds, nested: { duration: seconds, tracks: own.tracks, clips: own.clips } });
          addToLibrary(doc, clip);
          const end = Math.max(0, ...doc.clips.filter((c) => c.kind !== 'audio').map((c) => c.start + c.duration)), shape = copy.doc.settings?.aspect;
          return {
            ...placeLayer(doc, clip, a, end), comp_id: clip.compId,
            places: own.clips.filter((c) => c.kind === 'placeholder').map((c) => ({ clip_id: c.id, for: c.name, start: round(c.start), duration: round(c.duration) })),
            texts: own.clips.filter((c) => c.text).map((c) => ({ clip_id: c.id, text: c.text.content })),
            ...(shape && shape !== doc.settings?.aspect ? { note: `It was made for ${shape}, this project is ${doc.settings?.aspect}: look at it with get_frames` } : {}),
          };
        });
      } catch (err) {
        await deleteKeys(rows.map((r) => r.key)).catch(() => {});
        throw err;
      }
    },
  },
];

export const ACCOUNT_TOOLS = [...brandTools, ...storageTools, ...templateTools];
