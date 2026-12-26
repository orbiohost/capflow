// The editor's animated graphics for an AI assistant: counters, charts, callouts, lower thirds…
// (add_motion) and animated maps (add_map): travel routes and highlighted countries or areas.
import { MOTION_ABOUT } from './catalogAbout.js';
import { badRequest } from '../errors.js';
import { makeClip } from '@framity/shared/studio/model';
import { FONT_FAMILIES } from '@framity/shared/studio/catalog';
import { COUNTRY_ALIASES, MAP_COUNTRIES, MAP_PLACES, MOTION_GRAPHICS } from '@framity/shared/studio/layerCatalog';
import { BASE, CLIP_CHANGES, P, applyClipChanges, brief, color, editableClip, num, obj, oneOf, placeLayer, round, str } from './helpers.js';
import { anyOf } from './schema.js';

const BY_ID = new Map(MOTION_GRAPHICS.map((g) => [g.id, g]));
const MAPS = ['map', 'region'];
// a device is only its frame here: add_device_mockup gives it a screen
export const MOTION_IDS = MOTION_GRAPHICS.map((g) => g.id).filter((id) => !MAPS.includes(id) && id !== 'device');

/** What an assistant needs to know about one graphic's settings. */
export const settingsOf = (g) => Object.fromEntries(g.params.filter((p) => p.type !== 'photo').map((p) => [p.key, {
  about: p.hint ? `${p.label}. ${p.hint}` : p.label, type: { area: 'text (one item per line)', range: 'number', toggle: 'true / false', select: 'one of options' }[p.type] || p.type,
  ...(p.min !== undefined ? { min: p.min, max: p.max } : {}), ...(p.options ? { options: p.options } : {}), default: g.defaults[p.key],
}]));
export function motionInfo(id) {
  const g = BY_ID.get(id);
  if (!g) throw badRequest(`Unknown motion graphic "${id}". list_catalog kind "motion" has them`);
  return { id: g.id, name: g.name, group: g.group, default_duration: g.duration, ...(g.full ? { covers_the_frame: true } : { size_px_at_1080p: g.box }), settings: settingsOf(g) };
}

function settings(g, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('settings must be an object');
  const out = {};
  for (const [key, v] of Object.entries(input)) {
    const p = g.params.find((x) => x.key === key && x.type !== 'photo');
    if (!p) throw badRequest(`${g.name} has no setting "${key.slice(0, 40)}". It has: ${g.params.filter((x) => x.type !== 'photo').map((x) => x.key).join(', ')}`);
    const what = `${g.id}.${key}`;
    switch (p.type) {
      case 'number': out[key] = num(v, what); break;
      case 'range': out[key] = num(v, what, { min: p.min, max: p.max }); break;
      case 'toggle': out[key] = v === true || v === 'true'; break;
      case 'select': out[key] = oneOf(v, p.options, what); break;
      case 'color': out[key] = color(v, what); break;
      case 'font': out[key] = oneOf(v, FONT_FAMILIES, 'font'); break;
      case 'area': out[key] = str(Array.isArray(v) ? v.join('\n') : typeof v === 'number' ? String(v) : v, what); break;
      default: out[key] = str(Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? String(v) : v, what);
    }
  }
  return out;
}

function newMotion(doc, g, motion, a, name) {
  const clip = makeClip('motion', {
    name: a.name ? str(a.name, 'name', 200) : name || g.name,
    duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.2, max: 3600 }) : g.duration,
    motion: { type: g.id, ...structuredClone(g.defaults), ...motion },
  });
  if (a.transform) applyClipChanges(doc, clip, { transform: a.transform });
  return placeLayer(doc, clip, a);
}

function motionClip(doc, id, maps) {
  const clip = editableClip(doc, id);
  if (clip.kind !== 'motion') throw badRequest(`That is a ${clip.kind} clip, not ${maps ? 'a map' : 'a motion graphic'}`);
  if (MAPS.includes(clip.motion?.type) !== maps) throw badRequest(maps ? 'That graphic is not a map: use update_motion' : 'That is a map: use update_map');
  return clip;
}

// ---- maps -----------------------------------------------------------------------------------

const COUNTRIES = new Map(MAP_COUNTRIES.map((n) => [n.toLowerCase(), n]));
/** A country as the map names it (the same lookup the map does). */
function country(v, what = 'country') {
  const k = str(v, what, 80).trim().toLowerCase();
  const name = COUNTRIES.get(Object.hasOwn(COUNTRY_ALIASES, k) ? COUNTRY_ALIASES[k] : k) || (k.length > 2 && MAP_COUNTRIES.find((n) => n.toLowerCase().startsWith(k)));
  if (!name) throw badRequest(`The map has no country "${String(v).slice(0, 60)}". list_catalog kind "maps" has the names (they are shortened, e.g. "Dem. Rep. Congo")`);
  return name;
}
const latLon = (o, what) => ({ lat: num(o.lat ?? o.latitude, `${what} lat`, { min: -85, max: 85 }), lon: num(o.lon ?? o.lng ?? o.longitude, `${what} lon`, { min: -180, max: 180 }) });

/** A place: a name the editor knows, or { name, lat, lon } for anywhere else. */
function place(v) {
  if (v && typeof v === 'object' && (v.lat !== undefined || v.latitude !== undefined)) {
    const name = v.name ? str(v.name, 'place name', 80) : '';
    return { name, ...latLon(v, name || 'place') };
  }
  const name = str(typeof v === 'object' && v ? v.name : v, 'place', 80).trim();
  const [city, where] = name.toLowerCase().split(',').map((s) => s.trim());
  const hit = MAP_PLACES.find((p) => p[0].toLowerCase() === name.toLowerCase()) || MAP_PLACES.find((p) => p[0].toLowerCase() === city && (!where || p[1].toLowerCase() === where));
  if (!hit) throw badRequest(`"${name}" is not in the editor's list of places: give it as { "name": "${name}", "lat": …, "lon": … }`);
  return { name: hit[0], lat: hit[2], lon: hit[3] };
}

function highlight(h) {
  if (typeof h === 'string') h = { country: h };
  if (!h || typeof h !== 'object') throw badRequest('Each highlight is a country name or an object');
  const look = { color: h.color === undefined ? '#ff6b35' : color(h.color, 'highlight color') };
  const label = (d) => (h.label === undefined ? d : str(h.label, 'highlight label', 80));
  if (h.country !== undefined) {
    const name = country(h.country);
    return { kind: 'country', name, label: label(name.toUpperCase()), ...look };
  }
  if (Array.isArray(h.area)) {
    if (h.area.length < 3 || h.area.length > 500) throw badRequest('An area needs 3 to 500 [lat, lon] points');
    return { kind: 'custom', name: h.name ? str(h.name, 'area name', 80) : 'Area', label: label(h.name ? str(h.name, 'area name', 80) : ''), points: h.area.map((q) => Object.values(latLon({ lat: q?.[0], lon: q?.[1] }, 'area point'))), ...look };
  }
  if (h.city !== undefined) {
    const p = place(h.lat !== undefined ? { name: h.city, lat: h.lat, lon: h.lon } : h.city);
    return { kind: 'city', ...p, radius: num(h.radius_km ?? 25, 'radius_km', { min: 0.5, max: 3000 }), label: label(p.name), ...look };
  }
  throw badRequest('A highlight needs country, city (+ radius_km) or area ([[lat, lon], …])');
}

/** What a map call says, as the graphic's own settings. */
function mapSettings(g, a) {
  const out = a.settings === undefined ? {} : settings(g, a.settings);
  const countries = a.highlights !== undefined && !Array.isArray(a.highlights) ? [a.highlights] : a.highlights;
  if (g.id === 'map') {
    if (a.places !== undefined) {
      if (!Array.isArray(a.places) || !a.places.length || a.places.length > 40) throw badRequest('places must list 1 to 40 places');
      out.stops = a.places.map(place);
    }
    if (countries) {
      out.highlight = countries.map((h) => country(typeof h === 'string' ? h : h?.country, 'highlight')).join(', ');
      const c = countries.find((h) => h?.color);
      if (c) out.highlightColor = color(c.color, 'highlight color');
    } else if (out.highlight) out.highlight = out.highlight.split(',').filter((s) => s.trim()).map((s) => country(s)).join(', ');
  } else {
    if (a.places !== undefined) throw badRequest('places are for a route map. Use highlights here (a city can be one: { city, radius_km })');
    if (countries) {
      if (!countries.length || countries.length > 40) throw badRequest('highlights must list 1 to 40 entries');
      out.highlights = countries.map(highlight);
    }
  }
  return out;
}

const MAP_ARGS = {
  places: { type: 'array', description: 'Route maps: the stops in order. A city name the editor knows ("Paris", "New York") or { name, lat, lon } for anywhere on Earth. One place just shows a pin', items: anyOf('', { type: 'string' }, { type: 'object', properties: { name: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: ['name'] }) },
  highlights: { type: 'array', description: 'Region maps: what to light up, each a country name or { country | city (+ radius_km, and lat / lon if unknown) | area: [[lat, lon], …] with name; label, color }. Route maps: country names to colour in (flat map only)', items: anyOf('', { type: 'string' }, { type: 'object', properties: { country: { type: 'string' }, city: { type: 'string' }, radius_km: { type: 'number' }, lat: { type: 'number' }, lon: { type: 'number' }, area: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, name: { type: 'string' }, label: { type: 'string' }, color: { type: 'string' } } }) },
  settings: { type: 'object', description: 'Look and camera. Route: projection (flat | globe), style (dark | light | satellite | vintage | neon | dots), camera (cinematic | follow | fit | zoomIn), vehicle (plane | car | train | ship | dot | none), routeColor, routeStyle, routeWidth, curve, labels, distance, units, frame (full | card), start, end, font. Region: style, camera (zoomIn | tour | fit | static), zoom, dim, lift, outline, glow, labelStyle, title, subtitle, reveal, stagger, drawTime, frame… list_catalog kind "maps" has them all' },
  name: { type: 'string' },
  transform: CLIP_CHANGES.transform,
};
const MOTION_ARGS = {
  settings: { type: 'object', description: 'The graphic\'s own settings: list_catalog kind "motion" with its id lists them. Lists (messages, checklist items, chart values) may be arrays' },
  name: { type: 'string' },
  transform: CLIP_CHANGES.transform,
};
const TIME_ARGS = { start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number', description: 'Default: what suits the graphic' }, track_id: { type: 'string' } };

/** `motion` with changes; a split graphic keeps its place in time. */
const change = (clip, changes) => {
  clip.motion = { ...clip.motion, ...changes };
};

export const MOTION_TOOLS = [
  {
    name: 'add_motion',
    title: 'Add an animated graphic',
    description: 'Add a ready-made animated graphic: counter, bars (chart), progress, timer, checklist, rating, callout, arrow, circle, marker, spotlight, lowerThird, location, badge, subscribe, follow, like, notification, chat, swipe, typing (a prompt or search field being typed in), stat (number card), lineChart, pie, table and more. Everything in it can be set. For maps use add_map, for a mouse cursor add_cursor.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, type: { type: 'string', enum: MOTION_IDS }, ...MOTION_ARGS, ...TIME_ARGS }, ['project_id', 'type']),
    apply: (doc, a) => {
      if (MAPS.includes(a.type)) throw badRequest('Use add_map for maps');
      const g = BY_ID.get(oneOf(a.type, MOTION_IDS, 'motion graphic'));
      return newMotion(doc, g, a.settings === undefined ? {} : settings(g, a.settings), a);
    },
  },
  {
    name: 'update_motion',
    title: 'Change an animated graphic',
    description: 'Change the settings, name or position of an animated graphic. Only what you give changes.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...brief(MOTION_ARGS, 'add_motion') }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = motionClip(doc, a.clip_id, false);
      if (a.settings !== undefined) change(clip, settings(BY_ID.get(clip.motion.type), a.settings));
      applyClipChanges(doc, clip, { name: a.name, transform: a.transform });
      return { clip_id: clip.id, start: round(clip.start), settings: Object.fromEntries(BY_ID.get(clip.motion.type).params.map((p) => [p.key, clip.motion[p.key]])) };
    },
  },
  {
    name: 'add_map',
    title: 'Add an animated map',
    description: 'Add an animated world map. kind "route": a vehicle travels between places while the camera follows, on a flat map or a 3D globe, with distances. kind "region": the camera flies in and countries, cities or your own areas light up with labels and a title. World maps with country borders; there are no streets. The map fills the frame unless settings.frame is "card".',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, kind: { type: 'string', enum: ['route', 'region'] }, ...MAP_ARGS, ...TIME_ARGS }, ['project_id', 'kind']),
    apply: (doc, a) => {
      const route = oneOf(a.kind, ['route', 'region'], 'kind') === 'route';
      if (route ? a.places === undefined : a.highlights === undefined) throw badRequest(route ? 'A route map needs places' : 'A region map needs highlights');
      const g = BY_ID.get(route ? 'map' : 'region');
      const s = mapSettings(g, a);
      const names = route ? s.stops.map((p) => p.name) : s.highlights.map((h) => h.name);
      return newMotion(doc, g, s, a, names.filter(Boolean).slice(0, 4).join(route ? ' → ' : ', ') || g.name);
    },
  },
  {
    name: 'update_map',
    title: 'Change a map',
    description: 'Change the places, highlights, look or camera of a map. Only what you give changes; places and highlights replace the old list.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...brief(MAP_ARGS, 'add_map') }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = motionClip(doc, a.clip_id, true);
      change(clip, mapSettings(BY_ID.get(clip.motion.type), a));
      applyClipChanges(doc, clip, { name: a.name, transform: a.transform });
      return { clip_id: clip.id, start: round(clip.start), kind: clip.motion.type === 'map' ? 'route' : 'region' };
    },
  },
];

export const mapCatalog = () => ({
  route: settingsOf(BY_ID.get('map')),
  region: settingsOf(BY_ID.get('region')),
  places: MAP_PLACES.map(([name, where]) => `${name}, ${where}`),
  any_other_place: '{ name, lat, lon }',
  countries: MAP_COUNTRIES,
});
export const motionCatalog = () => MOTION_GRAPHICS.filter((g) => MOTION_IDS.includes(g.id)).map((g) => ({ id: g.id, name: g.name, group: g.group, about: MOTION_ABOUT[g.id], settings: g.params.filter((p) => p.type !== 'photo').map((p) => p.key) }));
