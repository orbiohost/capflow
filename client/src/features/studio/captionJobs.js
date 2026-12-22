/*
 * Making captions from the sound of a video or audio file, with Framity's speech engine: the sound is
 * taken out here, transcribed on the server, and stored as that file's transcript. Used by the
 * Captions panel and by an AI assistant (agent/work.js).
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { useStudio } from './store';
import { getBlob } from './media';
import { activateTranscript, emptyCaptions, transcriptOf } from './captions';
import { captionsFromProject, fetchFramityProject, isProcessing, retranscribe, setLink, statusLabel } from './framity';
import { transcribeBlob } from './subtitles';
import { done, fail, work } from './advanced/job';

const S = useStudio.getState;

// audio files the server transcribes as they are (server/api/src/lib/video.js AUDIO_EXTENSIONS)
const SERVER_AUDIO = /\.(mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac|weba|aif|aiff|caf|amr|wma|mka)$/i;

/**
 * What to send for transcription. Only the sound matters, so a video's audio track is copied
 * into a small .m4a (no re-encode when the codec fits): a few MB instead of the whole video,
 * which made long or 4K clips wait minutes on the upload alone. Audio files go up as they are.
 * Anything that can't be cut down here is sent whole, as before.
 */
async function asUploadable(media, blob, onProgress) {
  if (media.type === 'audio' && SERVER_AUDIO.test(media.name)) return new File([blob], media.name, { type: blob.type || '' });
  const base = media.name.replace(/\.[^.]+$/, '');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    if (!(await input.getPrimaryAudioTrack().catch(() => null))) {
      if (media.type === 'video' && (await input.getPrimaryVideoTrack().catch(() => null))) throw new Error(`${media.name} has no sound to transcribe`);
    } else {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conv = await Conversion.init({ input, output, video: { discard: true }, audio: {} });
      if (conv.isValid) {
        conv.onProgress = (p) => onProgress?.(p);
        await conv.execute();
        return new File([output.target.buffer], `${base}.m4a`, { type: 'audio/mp4' });
      }
    }
  } catch (e) {
    if (/no sound/.test(e.message)) throw e;
    console.warn('captions: could not take the audio out, sending the whole file', e);
  } finally {
    input.dispose?.();
  }
  if (media.type === 'video') return new File([blob], media.name, { type: blob.type || 'video/mp4' });
  throw new Error(`${media.name}: this audio format cannot be prepared for transcription. Try MP3, M4A or WAV.`);
}

// one bar for the whole job: preparing 0-5 %, upload 5-25 %, the server's own progress 25-100 %
const PREP_END = 0.05;
const UPLOAD_END = 0.25;
/**
 * The server's real progress -> a task's bar, from `start` to 100 %, never moving backwards (a
 * translation queued after the transcription starts its own job at 0). The worker's message
 * ("Recognizing speech · about 2 min left") becomes the label.
 */
export function serverProgress(progress, start = UPLOAD_END) {
  let last = start;
  return (status, fraction, message) => {
    last = Math.max(last, start + (1 - start) * Math.max(0, Math.min(1, fraction ?? 0)));
    progress(last, message || statusLabel(status).toLowerCase());
  };
}

export const friendly = (e) => (e.status === 401 || /sign in|unauthor/i.test(e.message) ? new Error('Captions use the Framity speech engine: sign in to your account first') : e);

/** Store a server transcription as `mediaId`'s transcript and make it the one being edited (one undo step). */
export function setTranscript(project, mediaId) {
  const next = captionsFromProject(project, mediaId);
  S().commit((d) => (d.captions = activateTranscript(d.captions || emptyCaptions(), mediaId, { mediaId, segments: next.segments, language: next.language, engine: next.engine, capflowProjectId: project.id })));
}

/**
 * Transcribe one media item (re-uses the server copy when it already has one). `job`: an AI
 * assistant asked for it, so a problem is thrown instead of shown (see advanced/tracking.js).
 */
export function generateFor(mediaId, { lang, writing }, job = null) {
  const media = S().doc.media.find((m) => m.id === mediaId);
  if (!media) return job && fail(job, 'That file is not in the project');
  const existing = transcriptOf(S().doc.captions, mediaId);
  return work(`Captions · ${media.name}`, job, async (progress, signal) => {
    try {
      if (existing?.capflowProjectId) {
        const project = await retranscribe(existing.capflowProjectId, lang === 'auto' ? undefined : lang, undefined, serverProgress(progress), signal);
        setTranscript(project, mediaId);
      } else {
        progress(0, 'preparing audio');
        const file = await asUploadable(media, await getBlob(mediaId), (f) => progress(PREP_END * f, 'preparing audio'));
        let uploaded = false;
        const onServer = serverProgress(progress);
        const { projectId } = await transcribeBlob(file, media.name, { language: lang, writing }, (phase, f, message) => {
          // the upload reports phases (preparing / uploading / finishing), then the server its statuses
          if (!uploaded && !isProcessing(phase)) {
            progress(PREP_END + (UPLOAD_END - PREP_END) * Math.min(1, f || 0), phase === 'uploading' ? 'uploading' : phase);
            return;
          }
          uploaded = true;
          onServer(phase, f, message);
        }, signal);
        setTranscript(await fetchFramityProject(projectId), mediaId);
        // opening that upload from Projects comes back to this Studio project
        setLink(projectId, S().doc.id);
      }
      return done(job, `Captions added for ${media.name}`);
    } catch (e) {
      throw friendly(e);
    }
  }, { mediaId, kind: 'captions' });
}
