/**
 * The template a visitor picked in the gallery or on the landing page, remembered in the
 * browser so it survives the sign-in redirect and is applied to their next upload.
 */
import { findTemplate } from '@capflow/shared';

const KEY = 'capflow:pending-template';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function rememberTemplate(id) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() }));
  } catch {}
}

/** The remembered template (still valid and not too old), or null. */
export function pendingTemplate() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!saved || Date.now() - saved.at > MAX_AGE_MS) return null;
    return findTemplate(saved.id);
  } catch {
    return null;
  }
}

export function clearPendingTemplate() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
