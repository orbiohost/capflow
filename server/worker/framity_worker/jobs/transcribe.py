"""Transcription job: video or audio -> 16 kHz WAV -> speech provider -> transcript saved on the project."""
import math
import json
import threading
import time

from .. import db, storage
from ..config import CUEITO_CHUNK_SECONDS, ENGINE_NAMES, ENGINE_NOVA, engine_id
from ..media import RemoteSource, extract_audio, extract_thumbnail, extract_waveform, probe
from .preview import build_preview
from ..transcription import PROVIDER_NAMES, PROVIDER_WAPI, generate_title, load_settings, transcribe

# Job progress bands shown while a project is processed
PROGRESS_FETCH_START = 2.0
PROGRESS_FETCH_END = 20.0
PROGRESS_AUDIO = 24.0
PROGRESS_TRANSCRIBE_START = 25.0
PROGRESS_TRANSCRIBE_END = 95.0
HEARTBEAT_SECONDS = 1.5

# How much audio each provider finishes before it reports (see ProgressTracker), and the speed
# (audio seconds per wall-clock second) assumed until its first real report.
STUDIO_WINDOW_SECONDS = 480.0   # Studio decodes 16 x 30 s windows per GPU batch
NOVA_WINDOW_SECONDS = 98.0
MODAL_SPEED_GUESS = 2.0         # cloud GPU, incl. a possible cold start of ~20-40 s
WAPI_SPEED_GUESS = 12.0         # per piece in flight
WAPI_AUTO_PIECE_SECONDS = 30.0  # cueito.AUTO_PIECE_SECONDS
WAPI_PARALLEL_PIECE_SECONDS = 120.0  # cueito.PARALLEL_PIECE_SECONDS


def run(job, project):
    with storage.workspace() as work:
        _run(job, project, work)


def _run(job, project, work):
    job_id = job["id"]
    project_id = project["id"]
    video_key = storage.to_key(project["videoPath"])
    settings = load_settings()
    engine = engine_id(project["modelQuality"] if settings["modalEngine"] == "user" else settings["modalEngine"])
    print(f"[Worker] Starting transcription for project {project_id} ({settings['provider']} first, engine {engine}, file {video_key})...")

    db.update_job(job_id, status="processing", progress=PROGRESS_FETCH_START, log="Fetching your file...")
    db.update_project(project_id, status="extracting")
    fetch = _FetchProgress(job_id)
    # a very large file is read from storage as it goes instead of downloaded first
    video_path = storage.fetch_source(video_key, work / f"source{storage.suffix(video_key)}", makes=0.2, on_progress=fetch)
    if isinstance(video_path, RemoteSource):
        db.update_job(job_id, progress=PROGRESS_FETCH_END, log="Reading your file...")

    info = probe(video_path)
    kind = "video" if info.has_video else "audio"

    # check before spending GPU time: a long recording must not take more credits than there are.
    # (half a credit of grace: lengths are measured a little differently in the browser)
    need = db.caption_credits(info.duration)
    left = db.credits_left(project["userId"])
    if need > left + 0.5:
        if left < 1:
            raise db.QuotaError(
                "You have no credits left. Choose a plan, or buy extra credits if you're on one, on the Billing page."
            )
        raise db.QuotaError(
            f"Captions for this {kind} take {need} credits and you have {math.floor(left)} left. "
            "Trim it, or upgrade your plan or buy extra credits on the Billing page."
        )

    # The editor's light preview copy is encoded on the CPU while the speech provider works
    preview = PreviewBuilder(project, video_path, info, work / "preview.mp4", storage.suffix(video_key))
    preview.start()

    db.update_job(job_id, progress=PROGRESS_FETCH_END, log=f"Extracting the audio from your {kind}...")
    audio_path = work / "audio.wav"
    extract_audio(video_path, audio_path)

    # thumbnail + the WAV (kept so a later translation can re-read the speech) go up to S3 while
    # the speech is recognised: on a long video that upload alone used to take a while
    side = SideUploads(project, video_path, audio_path, info, work)
    side.start()

    db.update_job(job_id, progress=PROGRESS_AUDIO)
    db.update_project(
        project_id,
        status="transcribing",
        duration=float(info.duration),
        width=int(info.width),
        height=int(info.height),
        fps=float(info.fps),
    )

    with ProgressTracker(job_id, info.duration) as tracker:
        segments, detected_language = transcribe(
            audio_path,
            project["language"],
            engine=engine,
            on_progress=tracker.on_progress,
            on_provider=lambda provider, s: tracker.restart(*_provider_pace(provider, s, engine, project["language"])),
            settings=settings,
        )

    db.update_job(job_id, progress=96, log="Creating a title & word-level timing...")
    preview_fields = preview.finish()
    media_fields = side.finish()
    title = generate_title(segments, project["title"])
    transcript = {"segments": segments, "language": detected_language, "duration": info.duration}

    db.add_usage(project["userId"], info.duration, project_id=project_id, project_title=title)
    # "English translation" picked at upload: translate straight away. The project goes from
    # transcribing to translating, so the editor follows on without showing untranslated captions.
    translate_to = project.get("translateTo")
    fields = {"transcript": json.dumps(transcript), "title": title, **media_fields, **preview_fields}
    if translate_to:
        db.update_project(project_id, status="translating", translateTo=None, **fields)
        db.queue_job(project_id, "translation", {"target": translate_to})
    else:
        db.update_project(project_id, status="ready", **fields)
    db.update_job(
        job_id,
        status="completed",
        progress=100,
        log=f"Title: '{title}' | Provider: {tracker.provider_name} | Engine: {ENGINE_NAMES[engine]} | Language: {detected_language}",
    )
    print(f"[Worker] Transcription complete for project {project_id} -> Title: '{title}' ({len(segments)} segments)")


def _provider_pace(provider, settings, engine, language):
    """(label, window_seconds, speed_guess) for ProgressTracker.restart."""
    if provider == PROVIDER_WAPI:
        parallel = settings["parallel"]
        if (language or "auto") == "auto":
            piece = WAPI_AUTO_PIECE_SECONDS
        else:
            piece = min(CUEITO_CHUNK_SECONDS, WAPI_PARALLEL_PIECE_SECONDS) if parallel > 1 else CUEITO_CHUNK_SECONDS
        return PROVIDER_NAMES[provider], piece * parallel, WAPI_SPEED_GUESS * parallel
    window = NOVA_WINDOW_SECONDS if engine == ENGINE_NOVA else STUDIO_WINDOW_SECONDS
    return f"{PROVIDER_NAMES[provider]} · {ENGINE_NAMES[engine]}", window, MODAL_SPEED_GUESS


class _FetchProgress:
    """boto3 download callback -> job progress on the fetch band, at most every second."""

    def __init__(self, job_id):
        self.job_id = job_id
        self.done = 0
        self.total = 0
        self.last = 0.0
        self._lock = threading.Lock()  # boto3 calls back from several download threads

    def __call__(self, chunk_bytes, total_bytes):
        with self._lock:
            self.done += chunk_bytes
            self.total = total_bytes or self.total
            now = time.time()
            if not self.total or now - self.last < 1.0:
                return
            self.last = now
        span = PROGRESS_FETCH_END - PROGRESS_FETCH_START
        percent = PROGRESS_FETCH_START + span * min(1.0, self.done / self.total)
        try:
            db.update_job(self.job_id, progress=round(percent, 1),
                          log=f"Fetching your file... {self.done / 1e6:.0f} of {self.total / 1e6:.0f} MB")
        except Exception as e:  # noqa: BLE001 - progress is cosmetic
            print(f"[Worker] Progress update failed: {e}")


class SideUploads:
    """
    Thumbnail and audio upload on a background thread while the speech provider works. The
    thumbnail of an audio-only upload is a waveform picture. A failed thumbnail never fails the
    job; a failed audio upload only means a later translation re-extracts it from the source.
    """

    def __init__(self, project, video_path, audio_path, info, work):
        self.project, self.video_path, self.audio_path, self.info, self.work = project, video_path, audio_path, info, work
        self.fields = {}
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self._thread.start()

    def _run(self):
        project_id = self.project["id"]
        thumb_path = self.work / "thumb.jpg"
        try:
            if self.info.has_video:
                extract_thumbnail(self.video_path, thumb_path, min(1.0, self.info.duration / 2.0))
            else:
                extract_waveform(self.audio_path, thumb_path)
            thumb_key = storage.upload(thumb_path, storage.output_key(self.project, f"thumb_{project_id}.jpg"))
            self.fields["thumbnailPath"] = storage.media_url(thumb_key)
        except Exception as e:  # noqa: BLE001 - optional
            print(f"[Worker] Thumbnail skipped: {e}")
        try:
            audio_key = storage.upload(self.audio_path, storage.output_key(self.project, f"audio_{project_id}.wav"))
            self.fields["audioPath"] = storage.media_url(audio_key)
        except Exception as e:  # noqa: BLE001 - optional
            print(f"[Worker] Audio copy not saved: {e}")

    def finish(self):
        self._thread.join()
        return self.fields


class PreviewBuilder:
    """
    Makes the editor preview copy (see jobs/preview.py) on a background thread while the
    speech engine works. A failure here never fails the job: the editor plays the original.
    """

    def __init__(self, project, video_path, info, out_path, suffix):
        self.args = (project, video_path, info, out_path, suffix)
        self.fields = {}
        # re-transcribing: keep the copy we already made (or nothing to make: an audio upload)
        existing = storage.key_of_url(project.get("previewPath"))
        self.wanted = info.has_video and not (existing and storage.exists(existing))
        if not info.has_video:
            self.fields = {"previewStatus": "skipped"}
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
    Reports transcription progress on the 25%..95% band, every HEARTBEAT_SECONDS.

    Providers report after finishing a piece of audio (WAPI: each piece; Modal Studio: a GPU
    batch of ~8 min, Nova ~90 s), which can take a while. In between, the heartbeat estimates how
    far along the provider is from the speed measured so far, never running ahead of one window
    past the last real report, and never going backwards. It also keeps the job's updatedAt fresh
    so a long job isn't mistaken for an abandoned one. restart() is called when a provider starts
    (including a fallback after the first one failed).
    """

    def __init__(self, job_id, duration):
        self.job_id = job_id
        self.total = max(0.1, float(duration or 1.0))
        self.window = STUDIO_WINDOW_SECONDS
        self.speed_guess = MODAL_SPEED_GUESS
        self.provider_name = "-"
        self.started = time.time()
        self.done = 0.0              # seconds of audio actually transcribed by the current provider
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

    def restart(self, label, window_seconds, speed_guess):
        with self._lock:
            self.provider_name = label
            self.window = float(window_seconds)
            self.speed_guess = float(speed_guess)
            self.started = self.done_at = time.time()
            self.done = 0.0
        print(f"[Worker] Recognizing speech with {label}")
        try:
            # users only ever see branded names: the provider goes in the final log (admin) only
            db.update_job(self.job_id, progress=self.last_percent, log="Recognizing speech...")
        except Exception as e:  # noqa: BLE001
            print(f"[Worker] Progress update failed: {e}")

    def on_progress(self, seconds_done):
        with self._lock:
            if seconds_done > self.done:
                self.done = min(self.total, float(seconds_done))
                self.done_at = time.time()

    def _speed(self):
        """Seconds of audio per wall-clock second; a guess until the first report."""
        elapsed = self.done_at - self.started
        if self.done > 0 and elapsed > 0:
            return self.done / elapsed
        return self.speed_guess

    def _estimate(self):
        with self._lock:
            speed = self._speed()
            guessed = self.done + speed * (time.time() - self.done_at)
            # Never claim more than the window in progress, and never "finish" before the provider does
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
