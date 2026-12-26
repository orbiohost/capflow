// Video downloader (Tools → Video downloader): which links are accepted, who may use it, what
// quality each plan gets, and filing a finished download. The download itself runs in the
// importer service (server/importer), which picks ImportJob rows from the database.
import net from 'net';
import { prisma } from '../db.js';
import { HttpError } from './errors.js';
import { getPlan, storageUsage } from './plans.js';
import { deleteKeys } from './s3.js';
import { ensureStudioFolder, MAX_FOLDERS } from './storage.js';

// Only links from these sites are accepted, and the importer only runs these sites' extractors
// (yt-dlp's generic mode is off): otherwise anyone could make the server open any address,
// including private ones on its own network. Keep in step with server/importer/importer/sites.py.
export const SITES = {
  youtube: { name: 'YouTube', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  instagram: { name: 'Instagram', hosts: ['instagram.com'] },
  facebook: { name: 'Facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
  tiktok: { name: 'TikTok', hosts: ['tiktok.com'] },
  x: { name: 'X', hosts: ['x.com', 'twitter.com'] },
  vimeo: { name: 'Vimeo', hosts: ['vimeo.com'] },
  pinterest: { name: 'Pinterest', hosts: ['pinterest.com', 'pin.it'] },
};

// Pinterest also uses country domains (in.pinterest.com, pinterest.co.uk...)
const PINTEREST_COUNTRY = /^(?:[a-z]{2}\.)?pinterest\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/**
 * { site, url } for a link from an accepted site, or throws a 400 that says what is accepted.
 * sites: the settings' { site: on }, so the message names only the ones switched on.
 */
export function parseLink(value, sites = null) {
  const text = String(value ?? '').trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new HttpError(400, 'That does not look like a link. Paste the address of the video.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new HttpError(400, 'Only web links (https://…) can be used.');
  if (url.username || url.password || (url.port && url.port !== '443' && url.port !== '80')) {
    throw new HttpError(400, 'This link cannot be used.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (net.isIP(host)) throw new HttpError(400, 'This link cannot be used.');
  const site = Object.entries(SITES).find(([, s]) => s.hosts.some((h) => host === h || host.endsWith(`.${h}`)))?.[0]
    || (PINTEREST_COUNTRY.test(host) ? 'pinterest' : null);
  if (!site) throw new HttpError(400, `Links from ${host} are not supported. Use a link from ${siteList(sites)}.`);
  url.hash = '';
  url.protocol = 'https:';
  return { site, url: url.toString().slice(0, 2000) };
}

export const siteList = (sites = null) => {
  const names = Object.entries(SITES).filter(([id]) => sites?.[id] !== false).map(([, s]) => s.name);
  return names.length < 2 ? names[0] || 'a supported site' : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
};

// --- who may use it ----------------------------------------------------------------------------

// Admin → Downloader. Off until switched on: first for chosen accounts (by email), later for
// everyone. Each site can be switched off on its own (when it blocks the server, or legal says no).
export const DEFAULT_DOWNLOADER = {
  enabled: false, // everyone
  emails: [], // these accounts may use it while it is off for everyone
  blocked: [], // never these accounts (repeat copyright complaints)
  // Instagram only: YouTube refuses most links from the server's address (a bot check)
  sites: Object.fromEntries(Object.keys(SITES).map((k) => [k, k === 'instagram'])),
  // best quality per plan code (short side: 720, 1080, 1440, 2160); unset follows the plan's export
  qualities: {},
  // one public video per site, checked by the importer once a day (Admin -> Video downloader)
  testLinks: {},
  // where copyright complaints go; empty = the business email (Admin -> Business settings)
  reportEmail: '',
};

export const QUALITY_STEPS = [720, 1080, 1440, 2160];
const EMAIL = /^[^@\s]+@[^@\s]+$/;
const cleanEmails = (list) => [...new Set(list.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL.test(e)))].slice(0, 500);

export async function getDownloaderSettings() {
  const row = await prisma.setting.findUnique({ where: { id: 'downloader' } });
  let saved = {};
  try {
    saved = row ? JSON.parse(row.value) : {};
  } catch {}
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return {
    enabled: saved.enabled === true,
    emails: Array.isArray(saved.emails) ? saved.emails.filter((e) => typeof e === 'string') : [],
    blocked: Array.isArray(saved.blocked) ? saved.blocked.filter((e) => typeof e === 'string') : [],
    sites: { ...DEFAULT_DOWNLOADER.sites, ...obj(saved.sites) },
    qualities: obj(saved.qualities),
    testLinks: obj(saved.testLinks),
    reportEmail: typeof saved.reportEmail === 'string' ? saved.reportEmail : '',
  };
}

export async function saveDownloaderSettings(values) {
  const current = await getDownloaderSettings();
  const next = {
    enabled: values.enabled === undefined ? current.enabled : values.enabled === true,
    emails: Array.isArray(values.emails) ? cleanEmails(values.emails) : current.emails,
    blocked: Array.isArray(values.blocked) ? cleanEmails(values.blocked) : current.blocked,
    sites: Object.fromEntries(Object.keys(SITES).map((k) => [k, values.sites?.[k] === undefined ? current.sites[k] : values.sites[k] === true])),
    qualities:
      values.qualities && typeof values.qualities === 'object'
        ? Object.fromEntries(
            Object.entries(values.qualities)
              .filter(([code, q]) => /^[\w-]{1,40}$/.test(code) && QUALITY_STEPS.includes(Number(q)))
              .map(([code, q]) => [code, Number(q)]),
          )
        : current.qualities,
    // a test link must be a link the downloader itself accepts, for its own site
    testLinks:
      values.testLinks && typeof values.testLinks === 'object'
        ? Object.fromEntries(
            Object.keys(SITES)
              .map((k) => [k, String(values.testLinks[k] ?? '').trim()])
              .filter(([k, url]) => {
                if (!url) return false;
                try {
                  return parseLink(url).site === k;
                } catch {
                  return false;
                }
              })
              .map(([k, url]) => [k, parseLink(url).url]),
          )
        : current.testLinks,
    reportEmail: values.reportEmail === undefined ? current.reportEmail : EMAIL.test(String(values.reportEmail).trim()) ? String(values.reportEmail).trim() : '',
  };
  const json = JSON.stringify(next);
  await prisma.setting.upsert({ where: { id: 'downloader' }, update: { value: json }, create: { id: 'downloader', value: json } });
  return next;
}

/**
 * The request comes from the Android app (lib/api.js on the client sends this header there).
 * Google Play does not allow apps that download from sites like YouTube, so the tool is off in
 * the app, whatever the account may do on the web.
 */
export const fromAndroidApp = (req) => String(req?.get?.('x-framity-app') || req?.headers?.['x-framity-app'] || '').toLowerCase() === 'android';

/** May this user use the downloader (from this request: never in the Android app)? */
export async function downloaderAllowed(user, settings, req = null) {
  if (!user || fromAndroidApp(req)) return false;
  const s = settings || (await getDownloaderSettings());
  const email = String(user.email).toLowerCase();
  if (s.blocked.includes(email)) return false;
  return s.enabled || s.emails.includes(email);
}

export async function assertDownloader(user, req) {
  const settings = await getDownloaderSettings();
  if (fromAndroidApp(req)) throw new HttpError(403, 'The video downloader is not available in the Android app.');
  if (!(await downloaderAllowed(user, settings, req))) throw new HttpError(403, 'The video downloader is not available on your account.');
  return settings;
}

// --- plans ---------------------------------------------------------------------------------------

// The best quality a plan may download, as the short side of the picture, following the plan's
// export resolution: Free 720p, Basic 1080p, Plus and above 4K.
// Admin -> Video downloader can set another quality for a plan.
const QUALITY_BY_RESOLUTION = { '720p': 720, '1080p': 1080, original: 2160 };
export const maxQualityFor = (plan, settings = null) =>
  Number(settings?.qualities?.[plan?.code]) || QUALITY_BY_RESOLUTION[plan?.maxResolution] || 720;

// How many downloads one person may run at once: these limit load, not file size
export const concurrentFor = (plan) => (plan?.code === 'free' || !plan?.priceMonthly ? 1 : 3);

export const ACTIVE_STATUSES = ['queued', 'downloading', 'joining', 'saving', 'stored'];

// --- filing a finished download -----------------------------------------------------------------

const DOWNLOADS_FOLDER = 'Downloads';
const DEVICE_COPY_HOURS = 24;
const DAY = 24 * 60 * 60 * 1000;

async function downloadsFolder(userId) {
  const existing = await prisma.folder.findFirst({ where: { userId, kind: 'custom', name: DOWNLOADS_FOLDER }, orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  if ((await prisma.folder.count({ where: { userId } })) >= MAX_FOLDERS) return null;
  return prisma.folder.create({ data: { userId, name: DOWNLOADS_FOLDER, kind: 'custom' } });
}

const fail = (job, message) =>
  prisma.importJob.update({ where: { id: job.id }, data: { status: 'failed', errorMessage: message, progress: 0 } });

/**
 * The importer finished (status "stored"): a device copy just gets its expiry; a Storage
 * download is checked against the storage left (other files may have arrived meanwhile) and
 * listed in the Downloads folder. Runs from a short timer and whenever the list is read.
 */
export async function fileStoredJobs(userId = null) {
  const jobs = await prisma.importJob.findMany({ where: { status: 'stored', ...(userId ? { userId } : {}) }, take: 20 });
  for (const job of jobs) {
    // only one API process files each job
    const taken = await prisma.importJob.updateMany({ where: { id: job.id, status: 'stored' }, data: { status: 'filing' } });
    if (!taken.count) continue;
    try {
      await fileOne(job);
    } catch (err) {
      console.error('imports: filing a download failed', job.id, err);
      await prisma.importJob.update({ where: { id: job.id }, data: { status: 'stored' } }).catch(() => {});
    }
  }
}

/**
 * What is on its way into a Studio project, for the editor: { downloads: the ones moving and the
 * ones that failed lately, timeline: ids of Storage files that also go on the timeline }.
 */
export async function projectDownloads(userId, studioId) {
  const find = () => prisma.importJob.findMany({ where: { userId, studioId, hidden: { not: true }, createdAt: { gte: new Date(Date.now() - DAY) } }, orderBy: { createdAt: 'desc' }, take: 20 });
  let jobs = await find();
  // finished this moment: filed now instead of on the next tick
  if (jobs.some((j) => j.status === 'stored')) {
    await fileStoredJobs(userId);
    jobs = await find();
  }
  return {
    downloads: jobs
      .filter((j) => [...ACTIVE_STATUSES, 'stored', 'filing'].includes(j.status) || j.status === 'failed')
      .map((j) => ({ id: j.id, title: j.title || j.url, thumbnail: j.thumbnail || null, status: j.status === 'stored' || j.status === 'filing' ? 'saving' : j.status, progress: j.progress || 0, error: j.status === 'failed' ? j.errorMessage || 'The download failed.' : null })),
    timeline: jobs.filter((j) => j.onTimeline && j.storageFileId).map((j) => j.storageFileId),
  };
}

async function fileOne(job) {
  if (job.destination === 'device') {
    await prisma.importJob.update({
      where: { id: job.id },
      data: { status: 'done', progress: 1, expiresAt: new Date(Date.now() + DEVICE_COPY_HOURS * 60 * 60 * 1000) },
    });
    return;
  }
  const user = await prisma.user.findUnique({ where: { id: job.userId }, select: { plan: true } });
  const plan = await getPlan(user?.plan);
  const { used, limit } = await storageUsage(job.userId, plan);
  if (used + (job.bytes || 0) > limit) {
    await deleteKeys([job.fileKey]);
    await fail(job, 'Your storage filled up while the video was downloading. Free up space or upgrade, then try again.');
    return;
  }
  // "project": the Studio project's own folder, which the editor imports new files from (the
  // editor points its media at the same object, so storage counts it once)
  const folder =
    job.destination === 'project' && job.studioId
      ? await ensureStudioFolder(job.userId, job.studioId, { name: job.projectName })
      : await downloadsFolder(job.userId);
  if (!folder) {
    await deleteKeys([job.fileKey]);
    await fail(job, 'You have too many Storage folders to add a Downloads folder. Delete one, then try again.');
    return;
  }
  const isAudio = /\.m4a$/i.test(job.fileKey);
  const file = await prisma.storageFile.create({
    data: {
      userId: job.userId,
      folderId: folder.id,
      key: job.fileKey,
      name: job.fileName || (isAudio ? 'download.m4a' : 'download.mp4'),
      type: isAudio ? 'audio' : 'video',
      mime: isAudio ? 'audio/mp4' : 'video/mp4',
      size: job.bytes || 0,
      // a part lasts as long as the part
      duration: job.clipEnd != null && job.clipStart != null ? job.clipEnd - job.clipStart : job.duration || null,
      source: 'upload',
    },
  });
  await prisma.folder.update({ where: { id: folder.id }, data: { updatedAt: new Date() } });
  await prisma.importJob.update({ where: { id: job.id }, data: { status: 'done', progress: 1, storageFileId: file.id } });
}

/** Device copies past their 24 hours, and history older than 30 days. */
export async function cleanupImports() {
  const expired = await prisma.importJob.findMany({
    where: { destination: 'device', expiresAt: { lt: new Date() }, fileKey: { not: null } },
    select: { id: true, fileKey: true },
  });
  if (expired.length) {
    await deleteKeys(expired.map((j) => j.fileKey));
    await prisma.importJob.updateMany({ where: { id: { in: expired.map((j) => j.id) } }, data: { fileKey: null } });
    console.log(`imports: removed ${expired.length} expired device copies`);
  }
  // old history goes; a Storage download stays in Storage (its file row owns the object now)
  const old = await prisma.importJob.findMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * DAY) } }, select: { id: true, fileKey: true, destination: true, status: true } });
  const orphanKeys = old.filter((j) => j.fileKey && j.destination === 'device').map((j) => j.fileKey);
  if (orphanKeys.length) await deleteKeys(orphanKeys);
  if (old.length) await prisma.importJob.deleteMany({ where: { id: { in: old.map((j) => j.id) } } });
}

export function scheduleImports() {
  // a filing cut short by a restart is picked up again
  prisma.importJob.updateMany({ where: { status: 'filing' }, data: { status: 'stored' } }).catch(() => {});
  const tick = () => fileStoredJobs().catch((err) => console.error('imports: filing failed', err));
  setInterval(tick, 5_000).unref();
  const clean = () => cleanupImports().catch((err) => console.error('imports: cleanup failed', err));
  setTimeout(clean, 60_000).unref();
  setInterval(clean, 60 * 60 * 1000).unref();
}

// --- launch: test links and copyright removals ----------------------------------------------------

/** The importer's daily test of each site's test link: { requestedAt, ranAt, results: { site: { ok, at, message, title } } } */
export async function getDownloaderHealth() {
  const row = await prisma.setting.findUnique({ where: { id: 'downloader-health' } });
  try {
    return row ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}

/** Ask the importer to test every site's link now (it looks once a minute). */
export async function requestDownloaderTest() {
  const health = { ...(await getDownloaderHealth()), requestedAt: new Date().toISOString() };
  const value = JSON.stringify(health);
  await prisma.setting.upsert({ where: { id: 'downloader-health' }, update: { value }, create: { id: 'downloader-health', value } });
  return health;
}

/**
 * Remove a downloaded file after a copyright complaint: from S3, from Storage, and from any
 * Studio project that took it (the editor drops it on its next look at the folder). The history
 * keeps the row, marked "removed", so repeat complaints about one account can be seen.
 */
export async function takeDownImport(job) {
  if (job.fileKey) {
    const rows = await prisma.storageFile.findMany({ where: { userId: job.userId, key: job.fileKey } });
    for (const row of rows) {
      if (!row.mediaId) continue;
      const folder = await prisma.folder.findUnique({ where: { id: row.folderId } });
      if (folder?.studioId) await prisma.folder.update({ where: { id: folder.id }, data: { removedMediaIds: { push: row.mediaId } } });
      await prisma.studioMedia.deleteMany({ where: { userId: job.userId, mediaId: row.mediaId } });
    }
    await prisma.storageFile.deleteMany({ where: { userId: job.userId, key: job.fileKey } });
    await prisma.studioMedia.deleteMany({ where: { userId: job.userId, key: job.fileKey } });
    await deleteKeys([job.fileKey]);
  }
  return prisma.importJob.update({
    where: { id: job.id },
    data: { status: 'removed', fileKey: null, storageFileId: null, errorMessage: 'This file was removed after a copyright complaint.' },
  });
}
