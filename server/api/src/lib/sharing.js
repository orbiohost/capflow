// Working on a Studio project together: invite links, who has joined, comments pinned to a moment
// of the video, and who is in the project right now.
//
// A project stays its owner's: it is saved under the owner's account, its files count towards the
// owner's storage, and only the owner can delete or share it. Everyone else gets in with a link the
// owner made, signed in, with one of two roles:
//   comment   watch the project and comment on it
//   edit      change it too
// Every route asks accessTo() whose project it is and what the person may do.
import crypto from 'crypto';
import { prisma } from '../db.js';
import { badRequest, HttpError, notFound } from './errors.js';
import { emitProjectEvent } from './studioProjects.js';

export const ROLES = ['comment', 'edit'];
const RANK = { comment: 1, edit: 2, owner: 3 };
const MAX_MEMBERS = 50;
const MAX_COMMENTS = 2000;
const MAX_TEXT = 2000;

/**
 * Whose project this is and what this person may do with it: { ownerId, role }.
 * An id nobody shared with them is their own (an unknown one is a 404 further on, or a new project).
 * The server's own browser (a renderer ticket) only ever gets its owner's projects.
 */
export async function accessTo(req, clientId, need = 'comment') {
  const userId = req.user.id;
  if (!req.renderer) {
    const own = await prisma.studioProject.findUnique({ where: { userId_clientId: { userId, clientId } }, select: { id: true } });
    const member = own ? null : await prisma.studioMember.findUnique({ where: { memberId_projectId: { memberId: userId, projectId: clientId } }, select: { userId: true, role: true } });
    if (member) {
      if (RANK[member.role] >= RANK[need]) return { ownerId: member.userId, role: member.role };
      throw new HttpError(403, need === 'owner' ? 'Only the owner of this project can do that.' : 'You can comment on this project, but not change it.');
    }
  }
  return { ownerId: userId, role: 'owner' };
}

const nameOf = (user) => user?.name?.trim() || 'Someone';

// ---- links and people --------------------------------------------------------------------------

/** What the owner sees: the links there are and who has joined. */
export async function sharingOf(ownerId, projectId) {
  const [links, members] = await Promise.all([
    prisma.studioShare.findMany({ where: { userId: ownerId, projectId }, orderBy: { createdAt: 'asc' } }),
    prisma.studioMember.findMany({ where: { userId: ownerId, projectId }, orderBy: { createdAt: 'asc' }, include: { member: { select: { name: true } } } }),
  ]);
  return {
    links: Object.fromEntries(links.map((l) => [l.role, l.token])),
    members: members.map((m) => ({ id: m.memberId, name: nameOf(m.member), role: m.role, joinedAt: m.createdAt })),
  };
}

const roleOf = (value) => {
  if (!ROLES.includes(value)) throw badRequest('role must be comment or edit');
  return value;
};

/** The link for a role: made when there is none. */
export async function makeLink(ownerId, projectId, role) {
  roleOf(role);
  if (!(await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: ownerId, clientId: projectId } }, select: { id: true } }))) throw notFound('Sync the project to your account first');
  const where = { userId_projectId_role: { userId: ownerId, projectId, role } };
  const token = crypto.randomBytes(24).toString('base64url');
  const link = await prisma.studioShare.upsert({ where, update: {}, create: { userId: ownerId, projectId, role, token } });
  return link.token;
}

/** The link stops working. Who has joined with it stays until removed. */
export const removeLink = (ownerId, projectId, role) => prisma.studioShare.deleteMany({ where: { userId: ownerId, projectId, role: roleOf(role) } });

/** Open an invite link: the person joins the project. Returns { projectId, role }. */
export async function joinWith(user, token) {
  const link = /^[\w-]{20,64}$/.test(String(token || '')) ? await prisma.studioShare.findUnique({ where: { token: String(token) } }) : null;
  const project = link && await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: link.userId, clientId: link.projectId } }, select: { id: true } });
  if (!project) throw notFound('This invite link no longer works. Ask for a new one.');
  if (link.userId === user.id) return { projectId: link.projectId, role: 'owner' };
  // (their own project under the same id would hide the shared one)
  if (await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: user.id, clientId: link.projectId } }, select: { id: true } })) throw new HttpError(409, 'You have your own copy of this project in your account, so the shared one cannot be opened.');
  const where = { memberId_projectId: { memberId: user.id, projectId: link.projectId } };
  const had = await prisma.studioMember.findUnique({ where });
  if (had && had.userId === link.userId) {
    // a second link never takes anything away
    if (RANK[link.role] > RANK[had.role]) await prisma.studioMember.update({ where, data: { role: link.role } });
    return { projectId: link.projectId, role: RANK[link.role] > RANK[had.role] ? link.role : had.role };
  }
  if ((await prisma.studioMember.count({ where: { userId: link.userId, projectId: link.projectId } })) >= MAX_MEMBERS) throw new HttpError(409, `A project can be shared with ${MAX_MEMBERS} people`);
  const data = { userId: link.userId, role: link.role };
  await prisma.studioMember.upsert({ where, update: data, create: { ...data, memberId: user.id, projectId: link.projectId } });
  emitProjectEvent(link.userId, link.projectId, { type: 'sharing' });
  return { projectId: link.projectId, role: link.role };
}

export async function setRole(ownerId, projectId, memberId, role) {
  const { count } = await prisma.studioMember.updateMany({ where: { userId: ownerId, projectId, memberId }, data: { role: roleOf(role) } });
  if (!count) throw notFound('They are not in this project');
  cutOff(ownerId, projectId, memberId); // their editor connects again with the new role
}

/** Take someone out of the project (or leave it). Their open editor is cut off straight away. */
export async function removeMember(ownerId, projectId, memberId) {
  await prisma.studioMember.deleteMany({ where: { userId: ownerId, projectId, memberId } });
  cutOff(ownerId, projectId, memberId);
  emitProjectEvent(ownerId, projectId, { type: 'sharing' });
}

/** The projects others shared with this person, with the fields asked for: [{ project, role, owner }]. */
export async function sharedWith(userId, select) {
  const members = await prisma.studioMember.findMany({ where: { memberId: userId }, include: { user: { select: { name: true } } }, take: 200 });
  if (!members.length) return [];
  const projects = await prisma.studioProject.findMany({ where: { OR: members.map((m) => ({ userId: m.userId, clientId: m.projectId })) }, select: { ...select, userId: true } });
  return members.flatMap((m) => {
    const project = projects.find((p) => p.userId === m.userId && p.clientId === m.projectId);
    return project ? [{ project, role: m.role, owner: nameOf(m.user) }] : [];
  });
}

/** May this person read a file of someone else's: is it in a project shared with them? */
export async function mayRead(userId, ownerId, key) {
  const files = await prisma.studioMedia.findMany({ where: { userId: ownerId, key }, select: { projectId: true }, take: 100 });
  if (!files.length) return false;
  return !!(await prisma.studioMember.findFirst({ where: { memberId: userId, userId: ownerId, projectId: { in: files.map((f) => f.projectId) } }, select: { id: true } }));
}

/** Everything about sharing a project that is being deleted. */
export async function deleteSharing(ownerId, projectId) {
  const where = { userId: ownerId, projectId };
  const members = await prisma.studioMember.findMany({ where, select: { memberId: true } });
  await prisma.studioShare.deleteMany({ where });
  await prisma.studioMember.deleteMany({ where });
  await prisma.studioComment.deleteMany({ where });
  for (const m of members) cutOff(ownerId, projectId, m.memberId);
}

// ---- comments ----------------------------------------------------------------------------------

const comment = (c) => ({ id: c.id, parentId: c.parentId, authorId: c.authorId, author: nameOf(c.author), text: c.text, time: c.time, x: c.x, y: c.y, done: c.done, createdAt: c.createdAt });
const withAuthor = { author: { select: { name: true } } };

export async function listComments(ownerId, projectId) {
  const list = await prisma.studioComment.findMany({ where: { userId: ownerId, projectId }, orderBy: { createdAt: 'asc' }, include: withAuthor, take: MAX_COMMENTS });
  return list.map(comment);
}

const textOf = (value) => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw badRequest('Write something first');
  if (text.length > MAX_TEXT) throw badRequest(`A comment can have ${MAX_TEXT} characters`);
  return text;
};
const part = (v) => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

/** { text, time, x?, y? } (x, y: the spot in the picture, 0..1), or { text, parentId } for an answer. */
export async function addComment(ownerId, projectId, authorId, body) {
  const text = textOf(body?.text);
  if (!(await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: ownerId, clientId: projectId } }, select: { id: true } }))) throw notFound('Project not found');
  if ((await prisma.studioComment.count({ where: { userId: ownerId, projectId } })) >= MAX_COMMENTS) throw new HttpError(409, 'This project has too many comments. Delete some first.');
  let place;
  if (body.parentId != null) {
    const parent = await prisma.studioComment.findFirst({ where: { id: String(body.parentId), userId: ownerId, projectId } });
    if (!parent) throw notFound('That comment was deleted');
    place = { parentId: parent.parentId || parent.id, time: parent.time, x: null, y: null };
  } else {
    if (!Number.isFinite(body?.time) || body.time < 0 || body.time > 1e6) throw badRequest('time must be a moment of the video, in seconds');
    const x = part(body.x), y = part(body.y);
    place = { parentId: null, time: body.time, x: y === null ? null : x, y: x === null ? null : y };
  }
  const saved = await prisma.studioComment.create({ data: { userId: ownerId, projectId, authorId, text, done: false, ...place }, include: withAuthor });
  emitProjectEvent(ownerId, projectId, { type: 'comments' });
  return comment(saved);
}

/** { text } by who wrote it; { done } by anyone in the project. */
export async function changeComment(ownerId, projectId, id, userId, body) {
  const where = { id, userId: ownerId, projectId };
  const c = await prisma.studioComment.findFirst({ where });
  if (!c) throw notFound('That comment was deleted');
  const data = {};
  if (body?.text !== undefined) {
    if (c.authorId !== userId) throw new HttpError(403, 'Only who wrote a comment can change it');
    data.text = textOf(body.text);
  }
  if (body?.done !== undefined) data.done = !!body.done;
  const saved = await prisma.studioComment.update({ where: { id: c.id }, data, include: withAuthor });
  emitProjectEvent(ownerId, projectId, { type: 'comments' });
  return comment(saved);
}

/** By who wrote it, or the project's owner; its answers go too. */
export async function deleteComment(ownerId, projectId, id, userId) {
  const c = await prisma.studioComment.findFirst({ where: { id, userId: ownerId, projectId } });
  if (!c) return;
  if (c.authorId !== userId && userId !== ownerId) throw new HttpError(403, 'Only who wrote a comment, or the owner of the project, can delete it');
  await prisma.studioComment.deleteMany({ where: { userId: ownerId, projectId, OR: [{ id: c.id }, { parentId: c.id }] } });
  emitProjectEvent(ownerId, projectId, { type: 'comments' });
}

// ---- who is here -------------------------------------------------------------------------------
// In memory, like the change feed: the API runs as one instance.

const rooms = new Map(); // "owner:project" -> Map(client -> { client, userId, name, role, time, selection, x, y, close })
const roomKey = (ownerId, projectId) => `${ownerId}:${projectId}`;
// (what others may know: never the account's id)
const shown = ({ client, userId, name, role, time, selection, x, y, path }) => ({ client, by: userId, name, role, time, selection, x, y, path });
export const cleanClient = (v) => (/^[\w-]{6,40}$/.test(String(v || '')) ? String(v) : null);

const tellPeople = (ownerId, projectId) => emitProjectEvent(ownerId, projectId, { type: 'people', people: [...(rooms.get(roomKey(ownerId, projectId))?.values() || [])].map(shown) });

/** An editor opened the project; close() ends its connection. Returns what to call when it goes. */
export function enter(ownerId, projectId, { client, user, role, close }) {
  const key = roomKey(ownerId, projectId);
  const room = rooms.get(key) || rooms.set(key, new Map()).get(key);
  const me = { client, userId: user.id, name: nameOf(user), role, time: 0, selection: [], x: null, y: null, path: [], close };
  room.set(client, me);
  tellPeople(ownerId, projectId);
  return () => {
    // (the same editor may have connected again already)
    if (room.get(client) !== me) return;
    room.delete(client);
    if (!room.size) rooms.delete(key);
    tellPeople(ownerId, projectId);
  };
}

/** Where someone is: { time, selection, x, y, path } from their editor. */
export function moved(ownerId, projectId, client, userId, body) {
  const me = rooms.get(roomKey(ownerId, projectId))?.get(client);
  if (!me || me.userId !== userId) return false;
  const ids = (list, most) => (Array.isArray(list) ? list.filter((v) => typeof v === 'string' && v.length < 60).slice(0, most) : []);
  me.time = Number.isFinite(body?.time) ? Math.max(0, body.time) : me.time;
  me.selection = ids(body?.selection, 20);
  me.path = ids(body?.path, 8);
  me.x = part(body?.x);
  me.y = me.x === null ? null : part(body?.y);
  emitProjectEvent(ownerId, projectId, { type: 'moved', person: shown(me) });
  return true;
}

function cutOff(ownerId, projectId, userId) {
  for (const p of [...(rooms.get(roomKey(ownerId, projectId))?.values() || [])]) if (p.userId === userId) p.close();
}
