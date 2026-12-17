"""Translation job: translate a project's captions (Hindi <-> English <-> Hinglish), keeping timing."""
import json

from .. import db, storage
from ..config import engine_id
from ..media import extract_audio
from ..transcription import transcribe
from ..translation import TARGETS, translate_segments

PROGRESS_START, PROGRESS_END = 20.0, 95.0


def run(job, project):
    job_id, project_id = job["id"], project["id"]
    options = json.loads(job["renderOptions"] or "{}")  # Job.renderOptions carries the job's options
    target = options.get("target")
    if target not in TARGETS:
        raise ValueError(f"Unsupported translation language: {target!r}")

    transcript = json.loads(project["transcript"] or "{}")
    segments = transcript.get("segments") or []
    if not segments:
        raise ValueError("This project has no captions to translate yet.")

    print(f"[Worker] Translating project {project_id} ({project['language']} -> {target}, {len(segments)} segments)")
    db.update_job(job_id, status="processing", progress=8, log="Loading the translation engine...")

    def report(fraction):
        percent = PROGRESS_START + fraction * (PROGRESS_END - PROGRESS_START)
        db.update_job(job_id, progress=round(percent, 1), log=f"Translating captions: {round(percent)}%")

    source_language = project["language"]
    if source_language == "hinglish":
        # No local translator reads Roman-script Hindi reliably, so re-read the speech in Devanagari
        db.update_job(job_id, progress=10, log="Reading the speech in Hindi script...")
        segments = _hindi_segments(project)
        source_language = "hi"

    db.update_job(job_id, progress=PROGRESS_START, log="Translating captions...")
    translated = translate_segments(segments, target, source_language, on_progress=report)

    transcript["segments"] = translated
    transcript["language"] = target
    db.update_project(project_id, status="ready", language=target, transcript=json.dumps(transcript), errorMessage=None)
    db.update_job(job_id, status="completed", progress=100, log=f"Captions translated to {target}")
    print(f"[Worker] Translation complete for project {project_id}")


def _hindi_segments(project):
    """Transcribe the project's audio in Hindi (Devanagari) with the project's engine."""
    with storage.workspace() as work:
        # the 16 kHz WAV saved at transcription (old projects: the flat outputs/ layout)
        audio_key = storage.key_of_url(project["audioPath"]) or f"outputs/audio_{project['id']}.wav"
        audio_path = work / "audio.wav"
        if storage.exists(audio_key):
            storage.download(audio_key, audio_path)
        else:
            video_key = storage.to_key(project["videoPath"])
            # only the sound is taken: a very large file is read from storage, not downloaded
            video_path = storage.fetch_source(video_key, work / f"source{storage.suffix(video_key)}", makes=0.05)
            extract_audio(video_path, audio_path)
        segments, _ = transcribe(audio_path, "hi", engine=engine_id(project["modelQuality"]))
    return segments
