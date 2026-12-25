"""Worker loop: claim queued jobs from MongoDB and process them one at a time.

Run as many workers as you like (`docker compose up --scale worker=3`): claiming is atomic,
a stopped worker hands its job back to the queue, and a crashed worker's job is retried.
"""
import os
import re
import signal
import sys
import time
import traceback

from . import db, storage
from .config import BASE_DIR, ENGINE_NAMES, MAX_JOB_ATTEMPTS, MODAL_APP_NAME, POLL_INTERVAL_SECONDS, S3_BUCKET
from .jobs import HANDLERS, ai_prepare
from .media import DiskSpaceError, MediaError, MissingVideoError


class Shutdown(BaseException):
    """
    Raised from the SIGTERM/SIGINT handler so the current job can be handed back.
    A BaseException (like KeyboardInterrupt) so `except Exception` in job code can't swallow it.
    """


def _request_shutdown(signum, _frame):
    raise Shutdown(signal.Signals(signum).name)


def print_banner():
    print("==========================================")
    print("Framity AI Worker Daemon Started")
    print(f"Database: MongoDB ({db.database_host()})")
    print(f"Storage:  S3 bucket '{S3_BUCKET}'")
    print(f"Engines:  {', '.join(ENGINE_NAMES.values())} (Modal app '{MODAL_APP_NAME}'), WAPI; order set in Admin -> Transcription")
    print("==========================================")


# Users only see branded engine names, so scrub model identifiers out of error messages
_MODEL_NAME_PATTERNS = [
    (re.compile(r"[\w.-]*/?qwen[\w./-]*", re.I), "the Framity Nova model"),
    (re.compile(r"[\w.-]*/?(faster[-_ ]?)?whisper[\w./-]*", re.I), "the Framity Studio model"),
    (re.compile(r"[\w.-]*/?nllb[\w./-]*", re.I), "the translation model"),
    (re.compile(r"\blarge-v3\b", re.I), "Framity Studio"),
]


def user_facing(message):
    for pattern, replacement in _MODEL_NAME_PATTERNS:
        message = pattern.sub(replacement, message)
    return message


BUSY_MESSAGE = "Our servers are busy right now and couldn't finish this video. Please try again in a moment."
# Runs a job gets before a temporary failure is shown to the user (1 = no automatic retry)
AUTO_RETRY_RUNS = int(os.environ.get("AUTO_RETRY_RUNS", "2"))


def explain(error):
    """
    Exception -> (message for the user, worth retrying automatically?).
    Users get a plain explanation; the technical detail goes to the job log for the admin page.
    """
    text = str(error).lower()
    if isinstance(error, db.QuotaError):
        return str(error), False
    if isinstance(error, DiskSpaceError):
        return (
            f"This video is too large for our servers to process right now "
            f"(about {(error.source_bytes or error.size_bytes / 2.2) / 1e9:.1f} GB). Please try a smaller or shorter file, or contact support.",
            False,
        )
    if isinstance(error, MissingVideoError):
        return "We couldn't find the uploaded video anymore (uploads are removed after a while). Please upload it again.", False
    if isinstance(error, MediaError):
        if "audio" in text:
            return (
                "We couldn't read any audio from this video. Make sure it has sound, then upload it again.",
                False,
            )
        return (
            "We couldn't read this video file. It may be damaged or in an unsupported format. "
            "Try exporting it again as MP4 and re-uploading.",
            False,
        )
    if isinstance(error, MemoryError) or "out of memory" in text or "cannot allocate memory" in text:
        return (
            "Our servers are busy and ran out of capacity for this video. "
            "Please try again in a few minutes, or try a shorter clip.",
            True,
        )
    return BUSY_MESSAGE, True


def fail(job, message, project_id=None, detail=None):
    message = user_facing(message)
    fields = {"status": "failed", "errorMessage": message}
    if detail:
        fields["log"] = user_facing(f"Error detail: {detail}")[:1000]
    db.update_job(job["id"], **fields)
    if not project_id:
        return
    if job["type"] == "preview":
        # optional step: the editor plays the original instead, the project stays usable
        db.update_project(project_id, previewStatus="failed")
    elif job["type"] == "translation":
        # The original captions are untouched, so the project stays usable
        db.update_project(project_id, status="ready")
    else:
        db.update_project(project_id, status="error", errorMessage=message)


def retry_or_fail(job, project, error):
    """Retry temporary problems once quietly; otherwise tell the user what went wrong."""
    message, retryable = explain(error)
    runs = job["attempts"] or 1
    if retryable and runs < AUTO_RETRY_RUNS:
        print(f"[Worker] Job {job['id']} failed ({error}); retrying automatically (run {runs + 1}/{AUTO_RETRY_RUNS})")
        db.retry_job(job["id"], log="Hit a temporary problem, retrying automatically...")
        if job["type"] == "transcription":
            db.update_project(project["id"], status="queued")
        return
    fail(job, message, project["id"], detail=f"{type(error).__name__}: {error}")


def process(job):
    project = db.get_project(job["projectId"])
    if not project:
        fail(job, "Project not found")
        return

    if (job["attempts"] or 0) > MAX_JOB_ATTEMPTS:
        fail(
            job,
            "Our servers are under heavy load and couldn't finish this video. Please try again in a few minutes.",
            project["id"],
            detail=f"Gave up after {MAX_JOB_ATTEMPTS} attempts (worker kept stopping mid-job)",
        )
        return

    handler = HANDLERS.get(job["type"])
    if handler is None:
        fail(job, f"Unknown job type: {job['type']}")
        return

    try:
        handler(job, project)
    except Shutdown:
        print(f"[Worker] Shutting down; returning job {job['id']} to the queue")
        db.requeue_job(job["id"])
        raise
    except MissingVideoError as e:
        # every worker reads the same bucket, so there's no point retrying
        fail(job, explain(e)[0], project["id"], detail=str(e))
    except Exception as e:
        traceback.print_exc()
        try:
            retry_or_fail(job, project, e)
        except Exception as report_error:  # e.g. the database itself is unreachable
            print(f"[Worker] Could not record the failure of job {job['id']}: {report_error}")


def prepare_ai_edit(edit):
    """The files of an AI Editor video. The API tells the user when it fails (lib/ai/runner.js)."""
    if (edit["prepTries"] or 0) > MAX_JOB_ATTEMPTS:
        db.update_ai_edit(edit["id"], prepStatus="failed")
        return
    try:
        ai_prepare.run(edit)
    except Shutdown:
        db.update_ai_edit(edit["id"], prepStatus="queued")
        raise
    except Exception:
        traceback.print_exc()
        again = (edit["prepTries"] or 1) < AUTO_RETRY_RUNS
        db.update_ai_edit(edit["id"], prepStatus="queued" if again else "failed")


def check_engines():
    """Warn (don't exit) if the cloud engines aren't reachable: renders still work without them."""
    from datetime import datetime, timezone

    from . import cueito
    from .config import CUEITO_MODEL
    from .transcription import check_cloud_engines, load_settings

    # what this worker can reach, shown on Admin -> Transcription
    status = {
        "wapi": {"configured": cueito.enabled(), "ok": False, "error": None, "defaultModel": CUEITO_MODEL},
        "modal": {"configured": True, "ok": False, "error": None, "app": MODAL_APP_NAME},
    }
    if cueito.enabled():
        try:
            cueito.check(load_settings()["wapiModel"])  # the model the jobs will use, not only the default
            status["wapi"]["ok"] = True
            print("[Worker] WAPI (Cueito) transcription reachable.")
        except Exception as e:  # noqa: BLE001
            status["wapi"]["error"] = str(e)[:300]
            print(f"[Worker] WARNING: {e}. Transcription will use Modal.")
    else:
        status["wapi"]["error"] = "CUEITO_API_KEY is not set in server/.env"
    try:
        check_cloud_engines()
        status["modal"]["ok"] = True
        print("[Worker] Modal speech engines reachable (GPUs start on demand).")
    except Exception as e:  # noqa: BLE001
        status["modal"]["error"] = str(e)[:300]
        print(f"[Worker] WARNING: {e}")
    try:
        db.put_setting("transcriptionStatus", {**status, "checkedAt": datetime.now(timezone.utc).isoformat()})
    except Exception as e:  # noqa: BLE001
        print(f"[Worker] Could not save the provider status: {e}")


def main():
    sys.stdout.reconfigure(line_buffering=True)
    # FFmpeg filter paths are relative to the project root (see media._filter_path)
    os.chdir(BASE_DIR)
    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)
    print_banner()

    try:
        storage.check_bucket()
    except Exception as e:  # noqa: BLE001
        sys.exit(f"[Worker] Can't reach S3 bucket '{S3_BUCKET}': {e}. Check S3_BUCKET, AWS_REGION and the AWS keys.")

    try:
        check_engines()

        while True:
            try:
                # one of each in turn, so a long queue of one kind never holds up the other
                job = db.claim_next_job()
                if job:
                    process(job)
                edit = db.claim_ai_edit()
                if edit:
                    prepare_ai_edit(edit)
                if not job and not edit:
                    time.sleep(POLL_INTERVAL_SECONDS)
            except Exception as e:
                print(f"[Worker] Loop exception: {e}")
                time.sleep(POLL_INTERVAL_SECONDS)
    except Shutdown as reason:
        print(f"[Worker] Stopped ({reason}).")
