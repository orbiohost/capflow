// Cutting a photo out for AI assistants (../photoCutout.js). The server does it, so the editor does
// not have to be open.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CUTOUT_MAX_BYTES, CUTOUT_MINUTES, cutoutOf } from '@framity/shared/studio/photoCutout';
import { uid } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { prisma } from '../../db.js';
import { HttpError, badRequest, notFound } from '../errors.js';
import { cutOutPhoto } from '../photoCutout.js';
import { hit } from '../rate-limit.js';
import { getObject } from '../s3.js';
import { loadProject } from '../studioProjects.js';
import { edit } from './edit.js';
import { P, clipOf, obj, projectId, str } from './helpers.js';
import { storeMany, withRoom } from './mediaTools.js';
import { startWork } from './serverWork.js';
import { answerFor } from './soundTools.js';

const PER_HOUR = 60;

/** Show another picture in a clip, or in no clip when only the media was asked for. */
function show(doc, clipId, media) {
  if (clipId) {
    const clip = clipOf(doc, clipId);
    if (!ops.replaceSource(doc, clipId, media, doc.media.find((m) => m.id === clip.mediaId) || null)) throw badRequest('That clip can\'t show a picture');
    clip.cutout = false; // the cutout of people would only take more away
  }
  return { media_id: media.id, ...(clipId ? { clip_id: clipId } : { next: 'It is in the project\'s media. Put it on the timeline with add_media_clip.' }) };
}

export const PHOTO_TOOLS = [{
  name: 'cut_out_photo',
  title: 'Cut out a photo',
  description: `Removes the background of a photo with AI, whatever it shows: a product, a person, an animal, a car. Clean edges, also around hair, on a transparent background: put a colour, gradient, picture or shadow behind it. With clip_id the clip shows the cutout and keeps its place, size, keyframes and effects; with media_id the cutout is added to the project's media. The original stays in the media (replace_media brings it back). Uses ${CUTOUT_MINUTES} of the user's AI minutes per photo, nothing when the project already has the cutout. For a person in a video, update_clip remove_background is free.`,
  scope: 'write',
  inputSchema: obj({ ...P, clip_id: { type: 'string', description: 'A clip that shows a photo' }, media_id: { type: 'string', description: 'Or a photo of the project\'s media' } }, ['project_id']),
  run: async (user, a) => {
    const id = projectId(a);
    if ((a.clip_id === undefined) === (a.media_id === undefined)) throw badRequest('Give clip_id or media_id');
    const { project, doc: now } = await loadProject(user.id, id);
    const clipId = a.clip_id === undefined ? null : clipOf(now, str(a.clip_id, 'clip_id', 80)).id;
    const mediaId = clipId ? clipOf(now, clipId).mediaId : str(a.media_id, 'media_id', 80);
    const photo = now.media.find((m) => m.id === mediaId);
    if (!photo) throw clipId ? badRequest('That clip does not show a photo') : notFound(`No media ${mediaId} in this project. get_project lists the media`);
    if (photo.type !== 'image') throw badRequest('Only photos can be cut out this way. For a person in a video use update_clip with remove_background');
    if (photo.cutoutOf) throw badRequest('This is a cutout already');
    if (cutoutOf(now, mediaId)) {
      const out = await edit(user, { project_id: id }, (doc) => show(doc, clipId, cutoutOf(doc, mediaId)));
      return { ...out, ai_minutes_used: 0 };
    }
    const row = await prisma.studioMedia.findFirst({ where: { userId: user.id, mediaId }, select: { key: true, size: true } });
    if (!row) throw new HttpError(409, 'This photo has not reached the server yet. Try again when the editor has uploaded it.');
    if (row.size > CUTOUT_MAX_BYTES) throw badRequest('The photo is over 20 MB. Use a smaller version');
    if (!hit(`mcp-cutout:${user.id}`, PER_HOUR, 3600_000)) throw new HttpError(429, `At most ${PER_HOUR} photos an hour. Try again later.`);
    const work = await startWork(user.id, id, (report) => withRoom(user.id, async (folder) => {
      report(0.05, 'Reading the photo');
      const got = await getObject(row.key);
      const { file, minutes } = await cutOutPhoto(user, Buffer.from(await got.Body.transformToByteArray()), { projectId: project.id, title: project.name, report });
      report(0.9, 'Adding it to the project');
      const at = path.join(folder, 'cutout.webp');
      await writeFile(at, file);
      const name = `${photo.name.replace(/\.[a-z0-9]{1,5}$/i, '')} cutout`;
      const { out } = await storeMany(user, { id, files: [{ mediaId: uid('m_'), file: at, name, extra: { cutoutOf: mediaId, folder: photo.folder || '' } }], place: (doc, [m]) => show(doc, clipId, m) });
      return { ...out, ai_minutes_used: minutes };
    }));
    return answerFor(work, id);
  },
}];
