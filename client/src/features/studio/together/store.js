/*
 * Working on a project together: whose project it is, who else has it open right now, and the
 * comments pinned to moments of the video. Filled from the project's live feed (live.js).
 */
import { create } from 'zustand';

/** This editor (a tab) on the feed. */
export const CLIENT = `e${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;

const COLOURS = ['#ff6b81', '#ffb020', '#30d158', '#40c8e0', '#5e9bff', '#c77dff', '#ff8a4c', '#a3d977'];
/** A person's colour (by their account's id), the same in every editor and for their comments. */
export function colourOf(person) {
  let h = 0;
  for (const c of String(person)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLOURS[h % COLOURS.length];
}
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase() || '?';

const EMPTY = { projectId: null, role: null, people: [], comments: [], me: null, mine: false, state: 'idle', draft: null, active: null, showDone: false, sharing: 0 };

/**
 * role: 'owner' | 'edit' | 'comment' | null (not known yet). people: the other editors open.
 * me: this account's id as comments know it; mine: the project is this account's.
 * draft: a comment being written, { time, x, y, placing }. active: the comment picked in the list.
 */
export const useTogether = create((set) => ({
  ...EMPTY,
  reset: (projectId) => set({ ...EMPTY, projectId }),
  set,
}));
