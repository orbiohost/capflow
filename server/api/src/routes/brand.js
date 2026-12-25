// Brand kits and the editor library, kept per account so they are the same on every device.
//
//   GET    /api/brand                    { kits, assets, library }
//   POST   /api/brand/kits               { name, data } -> kit
//   PUT    /api/brand/kits/:id           { name?, data? } -> kit
//   DELETE /api/brand/kits/:id
//   POST   /api/brand/assets/start       { name, size, mime, kind } -> signed S3 form + token
//   POST   /api/brand/assets/finish      { token, width?, height? } -> asset
//   DELETE /api/brand/assets/:id         also takes it out of every kit
//   PUT    /api/brand/library            { savedColors, favoriteFonts } -> library
//
// Assets are served like other media, through /api/media/<key>, to their owner only.
import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { assertStorageFor, currentUsage } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { deleteUnusedKeys } from '../lib/storage.js';
import { objectSize, signedUploadForm, userKey } from '../lib/s3.js';

const router = Router();

const MB = 1024 * 1024;
const MAX_KITS = 20;
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const ASSET_KINDS = {
  logo: { exts: ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'], maxBytes: 25 * MB },
  image: { exts: ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'], maxBytes: 25 * MB },
  font: { exts: ['.ttf', '.otf', '.woff', '.woff2'], maxBytes: 10 * MB },
};

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const parse = (text, fallback) => {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
};

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/i;
const GRADIENT_TYPES = ['linear', 'radial', 'angular', 'diamond'];
const num = (v, min, max, def) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : def);

/** A gradient paint (client: studio/engine/paint.js), or null when it isn't one. */
function cleanGradient(g) {
  if (!g || typeof g !== 'object' || !GRADIENT_TYPES.includes(g.type)) return null;
  const stops = list(g.stops, 16)
    .map((st) => ({
      pos: num(st?.pos, 0, 1, 0),
      color: str(st?.color, 40),
      ...(st?.mid != null ? { mid: num(st.mid, 0.01, 0.99, 0.5) } : {}),
    }))
    .filter((st) => COLOR.test(st.color));
  if (stops.length < 2) return null;
  const center = Array.isArray(g.center) ? [num(g.center[0], -1, 2, 0.5), num(g.center[1], -1, 2, 0.5)] : [0.5, 0.5];
  return {
    type: g.type, angle: num(g.angle, -360, 360, 90), center, stops,
    ...(g.blend === 'oklab' ? { blend: 'oklab' } : {}),
    ...(g.name ? { name: str(g.name, 40) } : {}),
  };
}
const gradients = (v, max) => list(v, max).map(cleanGradient).filter(Boolean);

/** Keep only well-formed kit data, and only asset ids this user owns. */
function cleanKitData(raw, ownedIds) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    colors: list(data.colors, 40)
      .map((c) => ({ name: str(c?.name, 40), hex: str(c?.hex, 9).toLowerCase() }))
      .filter((c) => HEX.test(c.hex)),
    fonts: list(data.fonts, 12)
      .map((f) => ({
        family: str(f?.family, 80),
        role: ['heading', 'body', 'accent'].includes(f?.role) ? f.role : 'body',
        kind: f?.kind === 'custom' ? 'custom' : 'google',
        ...(f?.kind === 'custom' ? { assetId: str(f?.assetId, 64) } : {}),
      }))
      .filter((f) => f.family && (f.kind === 'google' || ownedIds.has(f.assetId))),
    logos: [...new Set(list(data.logos, 40).map((id) => str(id, 64)))].filter((id) => ownedIds.has(id)),
    texts: list(data.texts, 40)
      .map((t) => ({ label: str(t?.label, 40), value: String(t?.value ?? '').slice(0, 2000) }))
      .filter((t) => t.label || t.value.trim()),
    gradients: gradients(data.gradients, 24),
  };
}

function cleanLibrary(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    savedColors: [...new Set(list(data.savedColors, 60).map((c) => str(c, 9).toLowerCase()))].filter((c) => HEX.test(c)),
    favoriteFonts: [...new Set(list(data.favoriteFonts, 60).map((f) => str(f, 80)))].filter(Boolean),
    savedGradients: gradients(data.savedGradients, 32),
  };
}

const kitOut = (k) => ({ id: k.id, name: k.name, data: parse(k.data, {}), updatedAt: k.updatedAt });
const assetOut = (a) => ({ id: a.id, key: a.key, url: `/api/media/${a.key}`, name: a.name, kind: a.kind, mime: a.mime, size: a.size, width: a.width, height: a.height });

async function ownedAssetIds(userId) {
  const assets = await prisma.brandAsset.findMany({ where: { userId }, select: { id: true } });
  return new Set(assets.map((a) => a.id));
}

router.get('/', async (req, res) => {
  const [kits, assets, library] = await Promise.all([
    prisma.brandKit.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'asc' } }),
    prisma.brandAsset.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'asc' } }),
    prisma.studioLibrary.findUnique({ where: { userId: req.user.id } }),
  ]);
  res.json({ kits: kits.map(kitOut), assets: assets.map(assetOut), library: cleanLibrary(parse(library?.data, {})) });
});

router.post('/kits', async (req, res) => {
  const count = await prisma.brandKit.count({ where: { userId: req.user.id } });
  if (count >= MAX_KITS) throw badRequest(`You can have up to ${MAX_KITS} brand kits.`);
  const owned = await ownedAssetIds(req.user.id);
  const kit = await prisma.brandKit.create({
    data: { userId: req.user.id, name: str(req.body?.name, 60) || 'My brand', data: JSON.stringify(cleanKitData(req.body?.data, owned)) },
  });
  res.json({ kit: kitOut(kit) });
});

router.put('/kits/:id', async (req, res) => {
  const existing = await prisma.brandKit.findFirst({ where: { id: String(req.params.id), userId: req.user.id } });
  if (!existing) throw notFound('Brand kit not found');
  const changes = {};
  if (req.body?.name !== undefined) changes.name = str(req.body.name, 60) || existing.name;
  if (req.body?.data !== undefined) changes.data = JSON.stringify(cleanKitData(req.body.data, await ownedAssetIds(req.user.id)));
  const kit = await prisma.brandKit.update({ where: { id: existing.id }, data: changes });
  res.json({ kit: kitOut(kit) });
});

router.delete('/kits/:id', async (req, res) => {
  await prisma.brandKit.deleteMany({ where: { id: String(req.params.id), userId: req.user.id } });
  res.json({ ok: true });
});

router.post(
  '/assets/start',
  rateLimit({ name: 'brand-asset', limit: 200, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const kind = ASSET_KINDS[req.body?.kind] ? req.body.kind : null;
    if (!kind) throw badRequest('Invalid asset type');
    const name = str(req.body?.name, 120) || 'file';
    const ext = path.extname(name).toLowerCase();
    if (!ASSET_KINDS[kind].exts.includes(ext)) throw badRequest(`${kind === 'font' ? 'Fonts' : 'Images'} must be ${ASSET_KINDS[kind].exts.join(', ')}`);
    const size = Number(req.body?.size);
    if (!Number.isFinite(size) || size <= 0) throw badRequest('Invalid file size');
    if (size > ASSET_KINDS[kind].maxBytes) throw badRequest(`"${name}" is larger than ${ASSET_KINDS[kind].maxBytes / MB} MB.`);
    const { plan } = await currentUsage(req.user.id);
    await assertStorageFor(req.user.id, plan, size);

    const key = userKey(req.user.id, 'uploads', `brand_${crypto.randomUUID()}${ext}`);
    const form = await signedUploadForm(key, ASSET_KINDS[kind].maxBytes, { expiresIn: 3600 });
    const token = jwt.sign({ sub: req.user.id, key, name, kind, mime: str(req.body?.mime, 80) || null }, config.sessionSecret, {
      algorithm: 'HS256',
      audience: 'brand-asset',
      expiresIn: '2h',
    });
    res.json({ upload: form, token });
  },
);

router.post('/assets/finish', async (req, res) => {
  let details;
  try {
    details = jwt.verify(String(req.body?.token ?? ''), config.sessionSecret, { algorithms: ['HS256'], audience: 'brand-asset' });
  } catch {
    throw badRequest('This upload has expired. Please try again.');
  }
  if (details.sub !== req.user.id) throw badRequest('Invalid upload');
  const existing = await prisma.brandAsset.findUnique({ where: { key: details.key } });
  if (existing) return res.json({ asset: assetOut(existing) });
  const size = await objectSize(details.key);
  if (size === null) throw badRequest('The file never arrived. Please try again.');
  const dim = (v) => (Number.isInteger(v) && v > 0 && v < 100000 ? v : null);
  const asset = await prisma.brandAsset.create({
    data: { userId: req.user.id, key: details.key, name: details.name, kind: details.kind, mime: details.mime, size, width: dim(req.body?.width), height: dim(req.body?.height) },
  });
  res.json({ asset: assetOut(asset) });
});

router.delete('/assets/:id', async (req, res) => {
  const asset = await prisma.brandAsset.findFirst({ where: { id: String(req.params.id), userId: req.user.id } });
  if (!asset) return res.json({ ok: true });
  // take it out of every kit that uses it
  const kits = await prisma.brandKit.findMany({ where: { userId: req.user.id } });
  for (const kit of kits) {
    const data = parse(kit.data, {});
    const logos = (data.logos || []).filter((id) => id !== asset.id);
    const fonts = (data.fonts || []).filter((f) => f.assetId !== asset.id);
    if (logos.length !== (data.logos || []).length || fonts.length !== (data.fonts || []).length) {
      await prisma.brandKit.update({ where: { id: kit.id }, data: { data: JSON.stringify({ ...data, logos, fonts }) } });
    }
  }
  await prisma.brandAsset.delete({ where: { id: asset.id } });
  await deleteUnusedKeys([asset.key]); // a project that uses the logo keeps it
  res.json({ ok: true });
});

router.put('/library', async (req, res) => {
  const data = JSON.stringify(cleanLibrary(req.body));
  const library = await prisma.studioLibrary.upsert({
    where: { userId: req.user.id },
    create: { userId: req.user.id, data },
    update: { data },
  });
  res.json({ library: cleanLibrary(parse(library.data, {})) });
});

export default router;
