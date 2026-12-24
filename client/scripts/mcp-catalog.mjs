// Writes server/shared/src/studio/layerCatalog.js: the names, settings and defaults of the motion
// graphics, the Advanced mode effects and the map places, read from the editor's own definitions.
// The API (the MCP connector) needs them to check what an assistant asks for, but not the drawing
// code they live next to.
//
//   npm run mcp:catalog            write it (after changing engine/motion.js, engine/gfx/effects.js…)
//   npm run mcp:catalog -- --check fail when it is out of date
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, '../server/shared/src/studio/layerCatalog.js');

// the editor's imports leave out ".js", which Node wants
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !path.extname(specifier)) {
      const base = new URL(specifier, context.parentURL);
      for (const end of ['.js', '/index.js']) if (fs.existsSync(fileURLToPath(base) + end)) return next(base.href + end, context);
    }
    return next(specifier, context);
  },
});

const engine = (f) => import(pathToFileURL(path.join(root, 'src/features/studio/engine', f)).href);
const { MOTION } = await engine('motion.js');
const { GFX } = await engine('gfx/effects.js');
const { PLACES, ALIASES } = await engine('mapData.js');
const topo = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/world-atlas/countries-50m.json'), 'utf8'));

const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const motion = MOTION.map((g) => tidy({
  id: g.id, name: g.name, group: g.group, duration: g.dur, full: g.full || undefined, box: g.box, defaults: g.defaults,
  params: g.params.map(([key, type, label, o = {}]) => tidy({ key, type, label, min: o.min, max: o.max, step: o.step, options: o.options?.map(([v]) => v), hint: o.hint })),
}));
const gfx = GFX.map((d) => tidy({
  type: d.type, name: d.name, group: d.group, audio: d.audio || undefined, puppet: d.puppet || undefined, grid: d.handles === 'grid' || undefined, near: d.near || undefined, needsWebGPU: d.needsWebGPU || undefined,
  params: d.params.map((p) => tidy({ key: p.key, label: p.label, type: p.type, def: p.def, min: p.min, max: p.max, options: p.options, moved: p.at ? true : undefined })),
}));
const countries = topo.objects.countries.geometries.map((g) => g.properties?.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'en'));

const list = (name, about, rows) => `/** ${about} */\nexport const ${name} = [\n${rows.map((r) => `  ${JSON.stringify(r)},\n`).join('')}];\n`;
const text = [
  '// Made by client/scripts/mcp-catalog.mjs from the editor\'s definitions. Do not edit: run "npm run mcp:catalog" in client/.\n',
  list('MOTION_GRAPHICS', 'Motion graphics (client engine/motion.js): settings and defaults.', motion),
  list('LAYER_EFFECTS', 'Advanced mode effects (client engine/gfx/effects.js): settings and defaults.', gfx),
  list('MAP_PLACES', 'Places the maps know: [name, country, lat, lon].', PLACES),
  list('MAP_COUNTRIES', 'Country names on the maps.', countries),
  `/** Other names for countries, lower case. */\nexport const COUNTRY_ALIASES = ${JSON.stringify(ALIASES)};\n`,
].join('\n');

if (process.argv.includes('--check')) {
  const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (now !== text) {
    console.error('layerCatalog.js is out of date: run "npm run mcp:catalog" in client/');
    process.exit(1);
  }
  console.log('layerCatalog.js is up to date');
} else {
  fs.writeFileSync(OUT, text);
  console.log(`layerCatalog.js: ${motion.length} motion graphics, ${gfx.length} effects, ${PLACES.length} places, ${countries.length} countries (${Math.round(text.length / 1024)} KB)`);
}
