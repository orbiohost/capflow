/*
 * The live side of a shared project. The project's feed says who is here, where they are, and that
 * somebody saved or commented; this editor tells the others where it is, only while there are others.
 */
import { api } from '@/lib/api';
import { useStudio } from '../store';
import { hasUnsynced, setSharedRole, syncCurrent, syncedVersion } from '../sync';
import { CLIENT, useTogether } from './store';

const S = useStudio.getState;
const T = useTogether.getState;
const url = (id, rest) => `/api/studio/projects/${encodeURIComponent(id)}/${rest}`;

/** Are others in this project right now? */
export const withOthers = () => T().people.length > 0;

// ---- comments ------------------------------------------------------------------------------------

let loading = null, again = false;
export function loadComments(id = T().projectId) {
  if (!id) return null;
  if (loading) return (again = true), loading;
  loading = (async () => {
    try {
      do {
        again = false;
        const r = await api(url(id, 'comments'));
        if (T().projectId === id) T().set({ comments: r.comments, me: r.me, mine: r.owner, state: 'ready' });
      } while (again);
    } catch (e) {
      if (T().projectId === id) T().set({ state: e.status === 401 ? 'signedOut' : e.status === 404 ? 'none' : 'error' });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Say something: { text, time, x, y } or { text, parentId }. A project that isn't in the account yet goes there first. */
export async function sendComment(body) {
  const id = T().projectId;
  if (!syncedVersion(id) && hasUnsynced()) await syncCurrent({ auto: true });
  const { comment } = await api(url(id, 'comments'), { method: 'POST', body });
  T().set((s) => ({ comments: [...s.comments.filter((c) => c.id !== comment.id), comment], state: 'ready' }));
  loadComments(id);
  return comment;
}
export async function changeComment(cid, body) {
  const id = T().projectId;
  const { comment } = await api(url(id, `comments/${encodeURIComponent(cid)}`), { method: 'PATCH', body });
  T().set((s) => ({ comments: s.comments.map((c) => (c.id === cid ? comment : c)) }));
}
export async function deleteComment(cid) {
  const id = T().projectId;
  await api(url(id, `comments/${encodeURIComponent(cid)}`), { method: 'DELETE' });
  T().set((s) => ({ comments: s.comments.filter((c) => c.id !== cid && c.parentId !== cid) }));
}

// ---- where I am ----------------------------------------------------------------------------------

/** The picture in the viewer, on screen. */
export const frameRect = () => [...document.querySelectorAll('.studio .st-frame')].map((el) => el.getBoundingClientRect()).find((r) => r.width > 2 && r.height > 2) || null;

const EVERY = 350;
let pointer = null, last = '', timer = 0, lastAt = 0;
function tell() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = 0;
    const s = S(), id = T().projectId;
    if (!withOthers() || !s.doc || s.doc.id !== id) return;
    const here = { time: Math.round(s.time * 100) / 100, selection: s.selection.slice(0, 20), path: s.compPath.slice(0, 8), ...(pointer || {}) };
    const text = JSON.stringify(here);
    if (text === last) return;
    last = text;
    lastAt = Date.now();
    await api(url(id, 'here'), { method: 'POST', body: { client: CLIENT, ...here } }).catch(() => {});
  }, Math.max(0, EVERY - (Date.now() - lastAt)));
}

function followMe() {
  const move = (e) => {
    if (!withOthers()) return;
    const f = e.target?.closest?.('.st-frame, .st-preview') ? frameRect() : null;
    const x = f && (e.clientX - f.left) / f.width, y = f && (e.clientY - f.top) / f.height;
    const next = f && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 } : null;
    if (!next && !pointer) return;
    pointer = next;
    if (!timer) tell();
  };
  window.addEventListener('pointermove', move, { passive: true });
  const off = useStudio.subscribe((s, p) => {
    if (withOthers() && !timer && (s.time !== p.time || s.selection !== p.selection || s.compPath !== p.compPath)) tell();
  });
  return () => {
    window.removeEventListener('pointermove', move);
    off();
    clearTimeout(timer);
    timer = 0;
  };
}

// ---- the feed ------------------------------------------------------------------------------------

/** What this person may do in the open project; a commenter's editor refuses edits. */
export function setRole(role) {
  if (T().role === role) return;
  T().set({ role });
  useStudio.setState({ viewOnly: role === 'comment' });
}

/** Listen to a project's feed. `es` is its EventSource. Returns what to call at the end. */
export function listenToPeople(es, id) {
  if (T().projectId !== id) T().reset(id);
  const on = (type, fn) => es.addEventListener(type, (ev) => {
    let e = null;
    try {
      e = JSON.parse(ev.data);
    } catch {}
    if (e && T().projectId === id) fn(e);
  });
  on('role', (e) => {
    const before = T().role;
    if (before && before !== 'owner' && e.role === 'owner') {
      // taken out of the project while it was open
      useStudio.setState({ viewOnly: true });
      T().set({ role: 'gone', people: [] });
      return;
    }
    if (e.role !== 'owner') setSharedRole(id, e.role);
    setRole(e.role);
    if (before && before !== e.role) S().notify(e.role === 'edit' ? 'You can edit this project now' : 'You can comment on this project now, but not change it');
  });
  on('people', (e) => {
    const was = T().people, people = e.people.filter((p) => p.client !== CLIENT);
    T().set({ people });
    const news = people.filter((p) => !was.some((w) => w.client === p.client));
    if (news.length) {
      last = '';
      tell();
      S().notify(`${news.map((p) => p.name).join(', ')} ${news.length === 1 ? 'is' : 'are'} here`);
    }
  });
  on('moved', (e) => {
    if (e.person.client !== CLIENT) T().set((s) => ({ people: s.people.map((p) => (p.client === e.person.client ? e.person : p)) }));
  });
  on('comments', () => loadComments(id));
  on('sharing', () => T().set((s) => ({ sharing: s.sharing + 1 })));
  loadComments(id);
  return followMe();
}
