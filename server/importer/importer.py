"""Framity importer: runs the Video downloader's jobs (ImportJob rows queued by the API).

Two kinds of work, on separate threads so a quick link check never waits behind a 4K download:
  checks     a pasted link -> title, thumbnail, length and the qualities it really has
  downloads  the chosen quality -> joined with FFmpeg -> S3 -> "stored" (the API files it)
and, once a day or when the admin asks, each site's test link (framity_importer/health.py).

  python importer/importer.py            (PYTHONPATH must include server/worker and server/importer)

Settings (environment):
  IMPORTER_DOWNLOADS   downloads at once (default 2)
  IMPORTER_CHECKS      link checks at once (default 2)
"""
import json
import os
import shutil
import signal
import subprocess
import threading
import time
import traceback
import uuid

from framity_worker import storage
from framity_worker.config import WORK_DIR
from framity_worker.db import database_host, ping

from framity_importer import health, jobs
from framity_importer.errors import Cancelled, Stopping, UserError, plain_reason
from framity_importer.fetch import download, probe, safe_name
from framity_importer.sites import SITES, BlockedLink

DOWNLOADS = max(int(os.environ.get("IMPORTER_DOWNLOADS", "2")), 1)
CHECKS = max(int(os.environ.get("IMPORTER_CHECKS", "2")), 1)
IDLE_SECONDS = 1.5

stopping = threading.Event()


def site_name(job):
    return SITES.get(job["site"], {}).get("name", "The site")


def run_check(job):
    try:
        found = probe(job["url"], job["site"])
    except Stopping:
        jobs.requeue(job["id"], "checking")
        return
    except BlockedLink as e:
        print(f"[importer] blocked {job['id']}: {e}")
        jobs.update(job["id"], only_if=["checking"], status="failed", errorMessage="This link can't be opened.")
        return
    except Exception as e:  # noqa: BLE001 - every failure becomes a plain message
        print(f"[importer] check {job['id']} failed: {e}")
        jobs.update(job["id"], only_if=["checking"], status="failed", errorMessage=plain_reason(e, site_name(job)))
        return
    jobs.update(
        job["id"],
        only_if=["checking"],
        status="ready",
        title=found["title"],
        thumbnail=found["thumbnail"],
        duration=found["duration"],
        uploader=found["uploader"],
        options=json.dumps(found["options"]),
        claimedAt=None,
        errorMessage=None,
    )


def clock(seconds):
    """1m05s, 1h02m05s: a time for a file name (no colons)."""
    seconds = int(round(seconds))
    h, rest = divmod(seconds, 3600)
    m, s = divmod(rest, 60)
    return f"{h}h{m:02d}m{s:02d}s" if h else f"{m}m{s:02d}s"


def clip_of(job):
    """(start, end) in seconds when only part of the video was asked for, else None."""
    start, end = job.get("clipStart"), job.get("clipEnd")
    return (float(start), float(end)) if start is not None and end is not None else None


def run_download(job):
    job_id = job["id"]
    options = json.loads(job["options"] or "[]")
    option = next((o for o in options if o.get("id") == job["quality"]), None)
    if not option:
        jobs.update(job_id, status="failed", errorMessage="Choose a quality again.")
        return

    def should_stop():
        if stopping.is_set():
            raise Stopping()
        if jobs.status_of(job_id) not in ("downloading", "joining"):
            raise Cancelled()

    def on_progress(fraction):
        jobs.update(job_id, only_if=["downloading"], progress=fraction)

    def on_joining():
        jobs.update(job_id, only_if=["downloading"], status="joining", progress=0.9)

    with storage.workspace() as work:
        try:
            path, title = download(
                job["url"],
                job["site"],
                option,
                work,
                max_bytes=job["maxBytes"],
                on_progress=on_progress,
                on_joining=on_joining,
                should_stop=should_stop,
                clip=clip_of(job),
            )
            size = path.stat().st_size
            if job["maxBytes"] and size > job["maxBytes"]:
                raise UserError("This video is bigger than the storage you have left. Free up space or upgrade, then try again, or download it to your device instead.")
            should_stop()
            if not jobs.update(job_id, only_if=["downloading", "joining"], status="saving", progress=0.95):
                raise Cancelled()

            ext = path.suffix.lower()
            name = job["title"] or title
            clip = clip_of(job)
            if clip:
                name = f"{name[:120]} ({clock(clip[0])}-{clock(clip[1])})"
            # Storage or a project: an upload that counts towards the plan. Device: a temporary copy under
            # outputs/ (not counted), deleted by the API after 24 hours.
            area = "outputs" if job["destination"] == "device" else "uploads"
            key = f"users/{job['userId']}/{area}/dl_{uuid.uuid4().hex}{ext}"
            storage.upload(path, key)
            if not jobs.update(
                job_id,
                only_if=["saving"],
                status="stored",
                progress=0.99,
                fileKey=key,
                bytes=size,
                fileName=safe_name(name, ext),
                claimedAt=None,
            ):
                _delete(key)  # cancelled meanwhile
        except Stopping:
            jobs.requeue(job_id, "queued")
        except Cancelled:
            print(f"[importer] {job_id} cancelled")
        except BlockedLink as e:
            print(f"[importer] blocked {job_id}: {e}")
            jobs.update(job_id, only_if=["downloading", "joining", "saving"], status="failed", errorMessage="This video can't be downloaded from here.")
        except Exception as e:  # noqa: BLE001
            print(f"[importer] download {job_id} failed: {e}")
            if not isinstance(e, UserError):
                traceback.print_exc()
            jobs.update(job_id, only_if=["downloading", "joining", "saving"], status="failed", errorMessage=plain_reason(e, site_name(job)), progress=0.0)


def _delete(key):
    # framity_worker.storage has no delete: the worker never removes files
    storage._client.delete_object(Bucket=storage.S3_BUCKET, Key=key)


def loop(claim, run, name):
    while not stopping.is_set():
        try:
            job = claim()
        except Exception as e:  # noqa: BLE001 - the database may be away for a moment
            print(f"[importer] {name}: could not read the queue: {e}")
            stopping.wait(10)
            continue
        if not job:
            stopping.wait(IDLE_SECONDS)
            continue
        try:
            run(job)
        except Exception:  # noqa: BLE001 - one bad job must never stop the loop
            traceback.print_exc()


def report_tools():
    """yt-dlp's version, and whether YouTube can work: it needs Deno to solve its challenges."""
    import yt_dlp

    print(f"[importer] yt-dlp {yt_dlp.version.__version__}")
    deno = shutil.which("deno")
    if not deno:
        print("[importer] WARNING: Deno is not installed: YouTube will offer few qualities or refuse links (https://deno.com)")
        return
    try:
        out = subprocess.run([deno, "--version"], capture_output=True, text=True, timeout=20).stdout.split("\n")[0]
        print(f"[importer] JavaScript runtime for YouTube: {out}")
    except Exception as e:  # noqa: BLE001
        print(f"[importer] WARNING: Deno did not start ({e}): YouTube will offer few qualities or refuse links")


def main():
    print(f"[importer] database {database_host()}, {DOWNLOADS} download(s) and {CHECKS} check(s) at once")
    report_tools()
    ping()
    storage.check_bucket()
    WORK_DIR.mkdir(parents=True, exist_ok=True)

    def stop(*_):
        print("[importer] stopping: running downloads go back to the queue")
        stopping.set()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    threads = [threading.Thread(target=loop, args=(jobs.claim_check, run_check, f"check-{i}"), daemon=True) for i in range(CHECKS)]
    threads += [threading.Thread(target=loop, args=(jobs.claim_download, run_download, f"download-{i}"), daemon=True) for i in range(DOWNLOADS)]
    for t in threads:
        t.start()
    while not stopping.is_set():
        try:
            jobs.fail_exhausted()
        except Exception as e:  # noqa: BLE001
            print(f"[importer] sweep failed: {e}")
        try:
            if health.due():
                health.run()
        except Exception as e:  # noqa: BLE001
            print(f"[importer] test links failed: {e}")
        stopping.wait(60)
    for t in threads:
        t.join(timeout=25)


if __name__ == "__main__":
    main()
