from . import preview, render, transcribe, translate

# Job.type (set by the web app) -> handler(job, project)
HANDLERS = {
    "transcription": transcribe.run,
    "translation": translate.run,
    "render": render.run,
    "preview": preview.run,
}
