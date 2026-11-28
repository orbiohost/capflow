"""Transcription job: video -> audio -> Whisper -> transcript saved on the project."""
import json
import threading
import time

from .. import db, storage
from ..config import ENGINE_NAMES, ENGINE_NOVA, engine_id
from ..media import extract_audio, extract_thumbnail, probe
from .preview import build_preview, preview_key
from ..transcription import generate_title, transcribe

# Job progress bands shown in the editor's processing screen
PROGRESS_TRANSCRIBE_START = 30.0
PROGRESS_TRANSCRIBE_END = 92.0
HEARTBEAT_SECONDS = 2.0
# How much audio each engine decodes before it reports (see ProgressTracker).
# Studio decodes 16 x 30 s windows per GPU batch, so it usually reports once at the end.
STUDIO_WINDOW_SECONDS = 480.0
NOVA_WINDOW_SECONDS = 98.0
# Audio seconds per wall-clock second assumed before the first real report
# (cloud GPU incl. a possible cold start of ~20-40 s)
INITIAL_SPEED_GUESS = 2.0


def run(job, project):
    with storage.workspace() as work:
        _run(job, project, work)


def _run(job, project, work):
    job_id = job["id"]
    project_id = project["id"]
    video_key = storage.to_key(project["videoPath"])
    engine = engine_id(project["modelQuality"])
    engine_name = ENGINE_NAMES[engine]
    print(f"[Worker] Starting transcription for project {project_id} with {engine} (video: {video_key})...")

    db.update_job(job_id, status="processing", progress=5, log="Fetching your video...")
    db.update_project(project_id, status="extracting")
    video_path = storage.download(video_key, work / f"source{storage.suffix(video_key)}")

    db.update_job(job_id, progress=10)
    info = probe(video_path)

    # check before spending GPU time: a long video must not overrun the plan's minutes
    video_minutes = info.duration / 60.0
    left = db.minutes_left(project["userId"])
    if video_minutes > left + 0.05:
        if left < 0.1:
            raise db.QuotaError("You have no caption minutes left. Choose a plan on the Billing page to keep going.")
        raise db.QuotaError(
            f"This video is {video_minutes:.1f} min long but you only have {left:.1f} min left. "
            "Trim it, or upgrade your plan on the Billing page."
        )

    # The editor's light preview copy is encoded on the CPU while the GPU transcribes
    preview = PreviewBuilder(project, video_path, info, work / "preview.mp4", storage.suffix(video_key))
    preview.start()

    thumb_key = f"outputs/thumb_{project_id}.jpg"
    thumb_path = work / "thumb.jpg"
    extract_thumbnail(video_path, thumb_path, min(1.0, info.duration / 2.0))
    storage.upload(thumb_path, thumb_key)

    db.update_job(job_id, progress=12, log="Extracting audio track from video...")
    audio_key = f"outputs/audio_{project_id}.wav"
    audio_path = work / "audio.wav"
    extract_audio(video_path, audio_path)
    # kept so a later translation can re-read the speech without the video
    storage.upload(audio_path, audio_key)

    db.update_job(job_id, progress=30, log=f"Starting {engine_name}...")
    db.update_project(
        project_id,
        status="transcribing",
        duration=float(info.duration),
        width=int(info.width),
        height=int(info.height),
        fps=float(info.fps),
        thumbnailPath=storage.media_url(thumb_key),
        audioPath=storage.media_url(audio_key),
    )

    window = NOVA_WINDOW_SECONDS if engine == ENGINE_NOVA else STUDIO_WINDOW_SECONDS
    with ProgressTracker(job_id, info.duration, window) as tracker:
        segments, detected_language = transcribe(
            audio_path,
            project["language"],
            engine=engine,
            on_progress=tracker.on_progress,
        )

    preview_fields = preview.finish()

    db.update_job(job_id, progress=96, log="Creating engaging video title & word-level timing...")
    title = generate_title(segments, project["title"])
    transcript = {"segments": segments, "language": detected_language, "duration": info.duration}

    db.add_usage_minutes(project["userId"], info.duration / 60.0, project_id=project_id, project_title=title)
    # "English translation" picked at upload: translate straight away. The project goes from
    # transcribing to translating, so the editor follows on without showing untranslated captions.
    translate_to = project.get("translateTo")
    if translate_to:
        db.update_project(project_id, status="translating", translateTo=None, transcript=json.dumps(transcript),
                          title=title, **preview_fields)
        db.queue_job(project_id, "translation", {"target": translate_to})
    else:
        db.update_project(project_id, status="ready", transcript=json.dumps(transcript), title=title, **preview_fields)
    db.update_job(
        job_id,
        status="completed",
        progress=100,
        log=f"Title: '{title}' | Engine: {engine_name} | Language: {detected_language}",
    )
    print(f"[Worker] Transcription complete for project {project_id} -> Title: '{title}' ({len(segments)} segments)")


class PreviewBuilder:
    """
    Makes the editor preview copy (see jobs/preview.py) on a background thread while the
    speech engine works. A failure here never fails the job: the editor plays the original.
    """

    def __init__(self, project, video_path, info, out_path, suffix):
        self.args = (project, video_path, info, out_path, suffix)
        self.fields = {}
        key = preview_key(project["id"])
        # re-transcribing: keep the copy we already made
        self.wanted = not (project.get("previewPath") == storage.media_url(key) and storage.exists(key))
        self._thread = threading.Thread(target=self._build, daemon=True)

    def start(self):
        if self.wanted:
            self._thread.start()

    def _build(self):
        try:
            self.fields = build_preview(*self.args)
        except Exception as e:  # noqa: BLE001 - optional step
            print(f"[Worker] Editor preview skipped: {e}")
            self.fields = {"previewStatus": "failed"}

    def finish(self):
        """Project fields to save with the transcript."""
        if self.wanted:
            self._thread.join()
        return self.fields


class ProgressTracker:
    """
    Reports transcription progress on the 30%..92% band.

    The engines only report after finishing a whole window of audio (Studio: ~30 s, Nova: ~90 s),
    which on a CPU can take minutes. A background heartbeat therefore estimates how far into the
    current window the engine is from the speed measured so far, never running ahead of one window
    past the last real report. It also keeps the job's updatedAt fresh so a long job isn't mistaken
    for an abandoned one.
    """

    def __init__(self, job_id, duration, window_seconds):
        self.job_id = job_id
        self.total = max(0.1, float(duration or 1.0))
        self.window = float(window_seconds)
        self.started = time.time()
        self.done = 0.0              # seconds of audio actually transcribed
        self.done_at = self.started
        self.last_percent = PROGRESS_TRANSCRIBE_START
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._heartbeat, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_exc):
        self._stop.set()
        self._thread.join(timeout=5)

    def on_progress(self, seconds_done):
        with self._lock:
            if seconds_done > self.done:
                self.done = min(self.total, float(seconds_done))
                self.done_at = time.time()

    def _speed(self):
        """Seconds of audio per wall-clock second; a cautious guess until the first report."""
        elapsed = self.done_at - self.started
        if self.done > 0 and elapsed > 0:
            return self.done / elapsed
        return INITIAL_SPEED_GUESS

    def _estimate(self):
        with self._lock:
            speed = self._speed()
            guessed = self.done + speed * (time.time() - self.done_at)
            # Never claim more than the window in progress, and never "finish" before the engine does
            position = min(guessed, self.done + self.window, self.total * 0.99)
            remaining = (self.total - position) / speed if speed > 0 else None
        return position, remaining

    def _heartbeat(self):
        while not self._stop.wait(HEARTBEAT_SECONDS):
            try:
                position, remaining = self._estimate()
                span = PROGRESS_TRANSCRIBE_END - PROGRESS_TRANSCRIBE_START
                percent = PROGRESS_TRANSCRIBE_START + (position / self.total) * span
                percent = round(min(PROGRESS_TRANSCRIBE_END, max(self.last_percent, percent)), 1)
                self.last_percent = percent
                db.update_job(self.job_id, progress=percent, log=f"Recognizing speech{_eta_text(remaining)}")
            except Exception as e:  # noqa: BLE001 - a missed heartbeat must never break the job
                print(f"[Worker] Progress update failed: {e}")


def _eta_text(seconds):
    if seconds is None:
        return "..."
    if seconds < 45:
        return " · almost done..."
    minutes = round(seconds / 60)
    return f" · about {minutes} min left" if minutes > 1 else " · about 1 min left"
