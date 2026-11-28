/*
 * A rough idea of how much the device can take, so the preview can go easy on phones and
 * low-RAM laptops. The real detection (GPU model, hardware video, a GPU benchmark, battery)
 * lives in perf.js; this keeps the simple questions the rest of the editor asks.
 */
import { perfProfile } from './perf';

/** 'low' | 'normal' (kept for older callers; perf.js has four tiers). */
export function deviceTier() {
  return perfProfile().tier === 'low' ? 'low' : 'normal';
}

export const isLowEnd = () => deviceTier() === 'low';

/** Longest side we keep decoded images / GIF frames at. */
export const maxImageSide = () => ({ low: 2560, medium: 3072, high: 4096, ultra: 4096 })[perfProfile().tier] || 4096;
