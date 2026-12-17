"""Render job: build the .ass captions, export subtitle files, burn captions into the video."""
import json

from .. import db, storage
from ..captions import generate_ass
from ..exports import write_json, write_srt, write_txt, write_vtt
from ..framing import frame_size, read_framing
from ..media import build_render_command, probe, run_ffmpeg_with_progress

# Export resolutions name the short side of the frame, so the source's orientation is kept:
# a 1920x1080 landscape video exports at 1920x1080 for "1080p", a 9:16 one at 1080x1920.
TARGET_SHORT_SIDES = {"1080p": 1080, "720p": 720}


def target_size_for(resolution, width, height):
    """Output frame for a resolution choice; never upscales and keeps the aspect ratio."""
    short_side = TARGET_SHORT_SIDES.get(resolution)
    if not short_side or min(width, height) <= short_side:
        return width, height
    factor = short_side / min(width, height)
    even = lambda value: max(2, int(round(value * factor / 2)) * 2)  # noqa: E731 - x264 needs even sizes
    return even(width), even(height)


def run(job, project):
    with storage.workspace() as work:
        _run(job, project, work)


def _run(job, project, work):
    job_id = job["id"]
    project_id = project["id"]

    db.update_job(job_id, status="processing", progress=2, log="Fetching your video...")
    db.update_project(project_id, status="rendering")
    video_key = storage.to_key(project["videoPath"])
    # the render is about as big as the source; a very large source is read from storage as it goes
    video_path = storage.fetch_source(video_key, work / f"source{storage.suffix(video_key)}", makes=1.2)
    source = probe(video_path)
    db.update_job(job_id, progress=5)

    options = json.loads(job["renderOptions"] or "{}")
    style = json.loads(project["styleConfig"] or "{}")
    transcript = json.loads(project["transcript"] or '{"segments":[]}')
    segments = transcript.get("segments", [])
    # Crop / zoom / move chosen in the editor: the output frame may have another aspect ratio
    framing = read_framing(style)
    frame = frame_size(source.width, source.height, framing["frameAspect"])
    target_size = target_size_for(options.get("resolution"), *frame)

    # Every output of this job shares a name stem, e.g. outputs/sub_<project>_<job8>.srt
    tag = f"{project_id}_{job_id[:8]}"
    names = {
        "ass": f"sub_{tag}.ass",
        "srt": f"sub_{tag}.srt",
        "vtt": f"sub_{tag}.vtt",
        "txt": f"transcript_{tag}.txt",
        "json": f"transcript_{tag}.json",
        "video": f"render_{tag}.{'webm' if options.get('transparentWebm') else 'mp4'}",
    }
    files = {kind: work / name for kind, name in names.items()}

    files["ass"].write_text(generate_ass(transcript, style, *target_size, options, source.duration), encoding="utf-8")
    write_srt(segments, files["srt"])
    write_vtt(segments, files["vtt"])
    write_txt(segments, files["txt"])
    write_json(transcript, files["json"])

    cmd = build_render_command(
        video_path=video_path,
        ass_path=files["ass"],
        out_path=files["video"],
        source=source,
        target_size=target_size,
        framing=framing,
        duration=source.duration,
        options=options,
    )
    run_ffmpeg_with_progress(cmd, source.duration, on_progress=lambda pct: db.update_job(job_id, progress=pct))

    db.update_job(job_id, progress=99, log="Saving your video...")
    urls = {kind: storage.media_url(storage.upload(path, storage.output_key(project, names[kind]))) for kind, path in files.items()}

    db.update_job(
        job_id,
        status="completed",
        progress=100,
        outputVideoPath=urls["video"],
        outputSrtPath=urls["srt"],
        outputVttPath=urls["vtt"],
        outputAssPath=urls["ass"],
        outputTxtPath=urls["txt"],
        outputJsonPath=urls["json"],
    )
    db.update_project(project_id, status="done")
    print(f"[Worker] Render job completed for project {project_id} -> {urls['video']}")
