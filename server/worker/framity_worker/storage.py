"""Amazon S3 storage.

Each user has a folder: users/<userId>/uploads/ (what they sent) and users/<userId>/outputs/
(everything we make for them). Keys from before that layout (uploads/x, outputs/y) still work.
Keep in step with api/src/lib/s3.js.

FFmpeg needs real files, so each job downloads what it needs into its own scratch folder,
uploads the results, and the folder is deleted when the job ends (see `workspace`).
"""
import mimetypes
import re
import shutil
import uuid
from contextlib import contextmanager

import boto3
from botocore.exceptions import ClientError

from .config import S3_BUCKET, S3_ENDPOINT, S3_REGION, WORK_DIR
from .media import DiskSpaceError, MissingVideoError

# boto3 picks up AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or the instance role on AWS
_client = boto3.client("s3", region_name=S3_REGION, endpoint_url=S3_ENDPOINT or None)

_KEY_PATTERN = re.compile(r"^(?:users/[A-Za-z0-9_-]{1,64}/)?(uploads|outputs)/[\w.-]+$")
_USER_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_NAME = re.compile(r"^[\w.-]+$")


def output_key(project, name):
    """Where a file the worker makes for `project` goes: its owner's outputs/ folder."""
    user_id = str(project["userId"] or "")
    if not _NAME.match(name):
        raise ValueError(f"Not a file name: {name!r}")
    if not _USER_ID.match(user_id):
        # can't happen for real projects; the old flat layout is still readable everywhere
        return f"outputs/{name}"
    return f"users/{user_id}/outputs/{name}"

CONTENT_TYPES = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".wav": "audio/wav",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".srt": "text/plain; charset=utf-8",
    ".vtt": "text/vtt; charset=utf-8",
    ".ass": "text/plain; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}


def to_key(stored_path):
    """Project paths are bare keys ("uploads/x.mp4"); older projects stored "storage/uploads/x.mp4"."""
    key = re.sub(r"^/?(api/media/|storage/)", "", stored_path or "")
    if not _KEY_PATTERN.match(key):
        raise ValueError(f"Not a storage key: {stored_path!r}")
    return key


def suffix(key):
    """".mp4" from "uploads/upload_x.mp4" (ffprobe is happier with the right extension)."""
    dot = key.rfind(".")
    return key[dot:] if dot > key.rfind("/") else ".mp4"


def key_of_url(url):
    """The key behind a stored media URL ("/api/media/<key>"), or None when there is none."""
    try:
        return to_key(url) if url else None
    except ValueError:
        return None


def media_url(key):
    """URL the API serves a stored file from (it checks ownership, then redirects to S3)."""
    return f"/api/media/{key}"


# A job keeps the source plus what it makes from it (audio, preview copy or render), so it needs
# a bit more than twice the video's size; the headroom keeps the disk usable for everything
# else on the machine (other jobs, the database cache, other apps on a shared server).
DISK_NEEDED_FACTOR = 2.2
DISK_HEADROOM_BYTES = 3 * 1024**3


def _check_disk_space(key, dest):
    """The object's size (None if it can't be read); raises DiskSpaceError when it won't fit."""
    try:
        size = int(_client.head_object(Bucket=S3_BUCKET, Key=key)["ContentLength"])
    except ClientError:
        return None  # a missing object is reported by the download itself
    free = shutil.disk_usage(dest.parent).free
    if size * DISK_NEEDED_FACTOR + DISK_HEADROOM_BYTES > free:
        raise DiskSpaceError(int(size * DISK_NEEDED_FACTOR), free)
    return size


def download(key, dest, on_progress=None):
    """Download `key` to the local path `dest`. A missing object raises MissingVideoError;
    a video too big for this machine's free disk raises DiskSpaceError before anything is fetched.
    on_progress(chunk_bytes, total_bytes) is called as bytes arrive (from boto3's threads)."""
    size = _check_disk_space(key, dest)
    callback = (lambda n: on_progress(n, size or 0)) if on_progress else None
    try:
        _client.download_file(S3_BUCKET, key, str(dest), Callback=callback)
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            raise MissingVideoError(key) from e
        raise
    return dest


def exists(key):
    try:
        _client.head_object(Bucket=S3_BUCKET, Key=key)
        return True
    except ClientError:
        return False


def upload(path, key):
    ext = path.suffix.lower()
    content_type = CONTENT_TYPES.get(ext) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    _client.upload_file(str(path), S3_BUCKET, key, ExtraArgs={"ContentType": content_type})
    return key


def check_bucket():
    """Fail fast at startup if the bucket is unreachable or the credentials are wrong."""
    _client.head_bucket(Bucket=S3_BUCKET)


@contextmanager
def workspace():
    """A scratch folder for one job, removed afterwards even if the job fails."""
    path = WORK_DIR / uuid.uuid4().hex
    path.mkdir(parents=True)
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)
