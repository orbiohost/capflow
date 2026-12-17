"""Amazon S3 storage.

Each user has a folder: users/<userId>/uploads/ (what they sent) and users/<userId>/outputs/
(everything we make for them). Keys from before that layout (uploads/x, outputs/y) still work.
Keep in step with api/src/lib/s3.js.

Each job works in its own scratch folder, deleted when the job ends (see `workspace`). A source
video is downloaded there, unless it is very large: then FFmpeg reads it straight from S3 through
a signed link and only what the job makes goes on the disk (see `fetch_source`).
"""
import os
import mimetypes
import re
import shutil
import uuid
from contextlib import contextmanager

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from .config import S3_BUCKET, S3_ENDPOINT, S3_REGION, WORK_DIR
from .media import DiskSpaceError, MissingVideoError, RemoteSource

# boto3 picks up AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or the instance role on AWS
# SigV4: signed links (fetch_source) in the old format are refused by newer buckets
_client = boto3.client("s3", region_name=S3_REGION, endpoint_url=S3_ENDPOINT or None, config=Config(signature_version="s3v4"))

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
        raise DiskSpaceError(int(size * DISK_NEEDED_FACTOR), free, source_bytes=size)
    return size


# Videos from this size up are read from S3 instead of downloaded (WORKER_STREAM_FROM_GB). Below
# it a local copy is quicker: an encode reads the file more than once.
STREAM_FROM_BYTES = float(os.environ.get("WORKER_STREAM_FROM_GB", "4")) * 1024**3
# How long FFmpeg's signed link works. It must outlast the longest job on the biggest file; with
# temporary credentials (an instance role) the link also ends when they do.
STREAM_LINK_SECONDS = 12 * 3600


def _size_of(key):
    try:
        return int(_client.head_object(Bucket=S3_BUCKET, Key=key)["ContentLength"])
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            raise MissingVideoError(key) from e
        raise


def fetch_source(key, dest, *, makes=0.2, on_progress=None):
    """
    The source video for FFmpeg: a local copy at `dest` (a Path), or, for a very large file or
    one the disk can't hold, a RemoteSource that FFmpeg reads from S3 (str() is its signed link).
    `makes` is how much the job writes, as a share of the source's size (audio and preview
    copy ~0.2, a render ~1.2); that must fit either way, or DiskSpaceError is raised.
    """
    size = _size_of(key)
    free = shutil.disk_usage(dest.parent).free
    local_needs = size * (1 + makes) + DISK_HEADROOM_BYTES
    if size < STREAM_FROM_BYTES and local_needs <= free:
        return _fetch(key, dest, size, on_progress)
    stream_needs = size * makes + DISK_HEADROOM_BYTES
    if stream_needs > free:
        raise DiskSpaceError(int(size * makes), free, source_bytes=size)
    print(f"[Worker] Reading {key} from storage ({size / 1e9:.1f} GB) instead of downloading it")
    url = _client.generate_presigned_url("get_object", Params={"Bucket": S3_BUCKET, "Key": key}, ExpiresIn=STREAM_LINK_SECONDS)
    return RemoteSource(url, key=key, size=size, suffix=suffix(key), read_range=lambda start, length: _read_range(key, start, length))


def _read_range(key, start, length):
    end = start + length - 1
    return _client.get_object(Bucket=S3_BUCKET, Key=key, Range=f"bytes={start}-{end}")["Body"].read()


def room_left(dest_dir):
    """Free bytes in the scratch folder, less the headroom kept for the rest of the machine."""
    return shutil.disk_usage(dest_dir).free - DISK_HEADROOM_BYTES


def download(key, dest, on_progress=None):
    """Download `key` to the local path `dest`. A missing object raises MissingVideoError;
    a video too big for this machine's free disk raises DiskSpaceError before anything is fetched.
    on_progress(chunk_bytes, total_bytes) is called as bytes arrive (from boto3's threads)."""
    return _fetch(key, dest, _check_disk_space(key, dest), on_progress)


def _fetch(key, dest, size, on_progress):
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
