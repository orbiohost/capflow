import { prisma } from '../db.js';
import { HttpError, notFound } from './errors.js';
import { deleteKeys, toKey } from './s3.js';
import { deleteUnusedKeys } from './storage.js';

const OUTPUT_FIELDS = ['outputVideoPath', 'outputSrtPath', 'outputVttPath', 'outputAssPath', 'outputTxtPath', 'outputJsonPath'];

// Remove a deleted project's files from S3 (call after deleting its row). The source video,
// thumbnail and audio can be shared (duplicated projects, a Studio edit using the video, Storage
// files), so those only go once nothing points at them. `extra`: other keys that may be unused now.
export async function deleteProjectFiles(project, jobs = [], extra = []) {
  const outputs = jobs.flatMap((job) => OUTPUT_FIELDS.map((field) => toKey(job[field])));
  const shared = ['videoPath', 'previewPath', 'thumbnailPath', 'audioPath'].map((field) => toKey(project[field]));
  return (await deleteKeys(outputs)) + (await deleteUnusedKeys([...shared, ...extra]));
}

// Owner or admin. Someone else's project is a 403.
export async function findAccessibleProject(id, user, include) {
  const project = await prisma.project.findUnique({ where: { id }, include });
  if (!project) throw notFound('Project not found');
  if (project.userId !== user.id && user.role !== 'admin') throw new HttpError(403, 'Forbidden');
  return project;
}

// Owner only. Others get a 404 so we don't confirm the id exists.
export async function findOwnProject(id, user, include) {
  const project = await prisma.project.findUnique({ where: { id }, include });
  if (!project || project.userId !== user.id) throw notFound('Project not found');
  return project;
}

export function queueTranscription(projectId) {
  return prisma.job.create({
    data: { projectId, type: 'transcription', status: 'queued', progress: 0 },
  });
}

export function queueTranslation(projectId, target) {
  return prisma.job.create({
    data: { projectId, type: 'translation', status: 'queued', progress: 0, renderOptions: JSON.stringify({ target }) },
  });
}
