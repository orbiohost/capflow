"""
Editor preview copy: a version of the upload that browsers play and seek smoothly.

Made during transcription (in parallel with speech recognition), and on its own by a
"preview" job for projects uploaded before this existed. It is optional: if it fails, the
editor simply plays the original, so a preview job never marks the project as failed.
"""
import time

from .. import db, storage
from ..media import RemoteSource, make_preview, mp4_layout, preview_plan, probe

# a same-quality copy (remux) of a file read from storage needs about its size on the disk
REMUX_ROOM_FACTOR = 1.05


def preview_key(project):
    return storage.output_key(project, f"preview_{project['id']}.mp4")


def build_preview(project, video_path, info, out_path, suffix):
    """
    Make and upload the preview if this video needs one.
    Returns the project fields to save: previewStatus, and previewPath / previewSizeBytes when made.
    """
    # audio-only uploads have no picture to make smoother
    mode = preview_plan(info, suffix, mp4_layout(video_path)) if info.has_video else None
    if mode is None:
        return {"previewStatus": "skipped"}
    if mode == "remux" and isinstance(video_path, RemoteSource) and video_path.size * REMUX_ROOM_FACTOR > storage.room_left(out_path.parent):
        mode = "encode"  # a copy of a huge file won't fit on this disk: the light 720p version does

    started = time.time()
    make_preview(video_path, out_path, info, mode)
    key = preview_key(project)
    storage.upload(out_path, key)
    size = out_path.stat().st_size
    print(f"[Worker] Editor preview ({mode}) ready in {time.time() - started:.0f}s: {size / 1e6:.1f} MB -> {key}")
    return {"previewStatus": "ready", "previewPath": storage.media_url(key), "previewSizeBytes": float(size)}


def run(job, project):
    with storage.workspace() as work:
        _run(job, project, work)


def _run(job, project, work):
    job_id = job["id"]
    db.update_job(job_id, status="processing", progress=10, log="Optimising the video for smooth editing...")
    video_key = storage.to_key(project["videoPath"])
    suffix = storage.suffix(video_key)
    video_path = storage.fetch_source(video_key, work / f"source{suffix}", makes=0.2)
    info = probe(video_path)
    db.update_job(job_id, progress=40)

    try:
        fields = build_preview(project, video_path, info, work / "preview.mp4", suffix)
    except Exception as e:  # noqa: BLE001 - optional: the editor falls back to the original
        print(f"[Worker] Editor preview failed for project {project['id']}: {e}")
        db.update_project(project["id"], previewStatus="failed")
        db.update_job(job_id, status="completed", progress=100, log=f"Preview skipped: {e}"[:500])
        return

    db.update_project(project["id"], **fields)
    db.update_job(job_id, status="completed", progress=100, log=f"Preview: {fields['previewStatus']}")
