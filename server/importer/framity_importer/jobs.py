"""ImportJob rows (the API's Prisma schema owns them; field types must match it:
progress/bytes/duration/maxBytes are Float, attempts Int)."""
from datetime import timedelta

from pymongo import ReturnDocument

from framity_worker.db import _now, _to_document, get_db

COLLECTION = "ImportJob"
# a step with no update for this long was abandoned (the importer crashed or was restarted)
CHECK_STALE = timedelta(minutes=5)
DOWNLOAD_STALE = timedelta(minutes=15)
MAX_ATTEMPTS = 3


def _jobs():
    return get_db()[COLLECTION]


def claim_check():
    """Take the oldest link waiting to be checked (title, qualities)."""
    stale = _now() - CHECK_STALE
    raw = _jobs().find_one_and_update(
        {
            "status": "checking",
            "$or": [{"claimedAt": None}, {"claimedAt": {"$lt": stale}}],
            "attempts": {"$not": {"$gte": MAX_ATTEMPTS}},
        },
        {"$set": {"claimedAt": _now(), "updatedAt": _now()}, "$inc": {"attempts": 1}},
        sort=[("createdAt", 1)],
        return_document=ReturnDocument.AFTER,
    )
    return _to_document(raw)


def claim_download():
    """Take the oldest queued download, or one whose importer stopped mid-way."""
    stale = _now() - DOWNLOAD_STALE
    raw = _jobs().find_one_and_update(
        {
            "$or": [
                {"status": "queued"},
                {"status": {"$in": ["downloading", "joining", "saving"]}, "updatedAt": {"$lt": stale}},
            ],
            "attempts": {"$not": {"$gte": MAX_ATTEMPTS}},
        },
        {"$set": {"status": "downloading", "progress": 0.0, "claimedAt": _now(), "updatedAt": _now()}, "$inc": {"attempts": 1}},
        sort=[("createdAt", 1)],
        return_document=ReturnDocument.AFTER,
    )
    return _to_document(raw)


def fail_exhausted():
    """Jobs that failed their last attempt by crashing: say so instead of leaving them hanging."""
    stale = _now() - DOWNLOAD_STALE
    _jobs().update_many(
        {
            "status": {"$in": ["checking", "downloading", "joining", "saving"]},
            "attempts": {"$gte": MAX_ATTEMPTS},
            "updatedAt": {"$lt": stale},
        },
        {"$set": {"status": "failed", "errorMessage": "The download kept stopping. Try again later.", "updatedAt": _now()}},
    )


def status_of(job_id):
    row = _jobs().find_one({"_id": job_id}, {"status": 1})
    return row["status"] if row else None


def update(job_id, only_if=None, **fields):
    """Set fields; with only_if, only while the job is still in one of those statuses
    (so a cancel from the user is never overwritten). Returns True when it was updated."""
    for key in ("progress", "bytes", "duration", "maxBytes"):
        if fields.get(key) is not None:
            fields[key] = float(fields[key])
    query = {"_id": job_id}
    if only_if:
        query["status"] = {"$in": list(only_if)}
    return _jobs().update_one(query, {"$set": {**fields, "updatedAt": _now()}}).modified_count > 0


def requeue(job_id, status):
    """Shutting down: hand the job back without counting the attempt."""
    _jobs().update_one({"_id": job_id}, {"$set": {"status": status, "claimedAt": None, "updatedAt": _now()}, "$inc": {"attempts": -1}})
