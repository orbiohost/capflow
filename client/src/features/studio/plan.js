/*
 * Export limits of the signed-in user's plan (watermark, top resolution, transparent exports),
 * the same rules the server render used to apply. The Studio exports in the browser, so they
 * are applied here. Signed-out use gets the free plan's limits.
 */
import { api } from '@/lib/api';

const FREE = { maxResolution: '720p', watermark: true, transparentExport: false, allowed: true, reason: null, planName: 'Free', signedIn: false };
let cached = null;
let cachedAt = 0;

export async function exportLimits() {
  if (cached && Date.now() - cachedAt < 60_000) return cached;
  try {
    const d = await api('/api/billing');
    cached = { ...FREE, ...(d.exports || {}), planName: d.plan?.name || '', signedIn: true };
  } catch (e) {
    cached = { ...FREE, signedIn: e.status !== 401 && e.status !== 403 ? null : false };
  }
  cachedAt = Date.now();
  return cached;
}

/** Largest short side (px) the plan allows; Infinity for "original". */
export const maxShortSide = (limits) => ({ '720p': 720, '1080p': 1080 }[limits?.maxResolution] ?? Infinity);

export const WATERMARK_TEXT = 'CapFlow';
