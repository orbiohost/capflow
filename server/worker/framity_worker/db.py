"""MongoDB access. The web app owns the schema (Prisma); collections are User, Project, Job, Preset."""
import json
import uuid
from datetime import datetime, timedelta, timezone

from pymongo import MongoClient, ReturnDocument

from .config import DATABASE_URL, JOB_STALE_MINUTES, MONGODB_DB

_client = None


class Document(dict):
    """A Mongo document where missing optional fields read as None (Mongo omits unset fields)."""

    def __missing__(self, key):
        return None


def get_db():
    global _client
    if not DATABASE_URL.startswith("mongodb"):
        raise RuntimeError("DATABASE_URL must be a mongodb:// or mongodb+srv:// connection string")
    if _client is None:
        _client = MongoClient(DATABASE_URL, tz_aware=True, serverSelectionTimeoutMS=10000)
    return _client.get_default_database(MONGODB_DB)


def database_host():
    """Host part of DATABASE_URL, safe to print (no credentials)."""
    if "@" not in DATABASE_URL:
        return "not configured"
    return DATABASE_URL.split("@")[-1].split("/")[0]


def _now():
    return datetime.now(timezone.utc)


def _to_document(raw):
    """Prisma stores `id` as Mongo `_id`; expose it as `id` too."""
    if raw is None:
        return None
    doc = Document(raw)
    doc["id"] = doc["_id"]
    return doc


def claim_next_job(exclude_ids=()):
    """
    Atomically take the oldest runnable job so two workers never process the same one.
    Runnable = queued, or "processing" with no progress for JOB_STALE_MINUTES
    (its worker crashed or was killed mid-job).
    """
    stale_before = _now() - timedelta(minutes=JOB_STALE_MINUTES)
    raw = get_db()["Job"].find_one_and_update(
        {
            "$or": [
                {"status": "queued"},
                {"status": "processing", "updatedAt": {"$lt": stale_before}},
            ],
            # Jobs this worker already handed back (e.g. their video lives on another machine)
            "_id": {"$nin": list(exclude_ids)},
        },
        {"$set": {"status": "processing", "updatedAt": _now()}, "$inc": {"attempts": 1}},
        sort=[("createdAt", 1)],
        return_document=ReturnDocument.AFTER,
    )
    return _to_document(raw)


def claim_ai_edit():
    """The oldest AI Editor video whose files are waiting to be prepared (jobs/ai_prepare.py), or None."""
    stale_before = _now() - timedelta(minutes=JOB_STALE_MINUTES)
    raw = get_db()["AiEdit"].find_one_and_update(
        {"$or": [{"prepStatus": "queued"}, {"prepStatus": "processing", "prepAt": {"$lt": stale_before}}]},
        {"$set": {"prepStatus": "processing", "prepAt": _now()}, "$inc": {"prepTries": 1}},
        sort=[("createdAt", 1)],
        return_document=ReturnDocument.AFTER,
    )
    return _to_document(raw)


def update_ai_edit(edit_id, **fields):
    get_db()["AiEdit"].update_one({"_id": edit_id}, {"$set": {**fields, "prepAt": _now()}})


def requeue_job(job_id):
    """Hand a job back to the queue (used on shutdown) without counting it as an attempt."""
    get_db()["Job"].update_one(
        {"_id": job_id},
        {"$set": {"status": "queued", "updatedAt": _now()}, "$inc": {"attempts": -1}},
    )


def retry_job(job_id, log):
    """Put a failed job back in the queue for an automatic retry (the attempt still counts)."""
    get_db()["Job"].update_one(
        {"_id": job_id},
        {"$set": {"status": "queued", "progress": 0.0, "log": log, "updatedAt": _now()}},
    )


def ping():
    get_db().command("ping")


def get_project(project_id):
    return _to_document(get_db()["Project"].find_one({"_id": project_id}))


def update_job(job_id, **fields):
    # Job.progress is a Prisma Float; an int stored in Mongo makes Prisma reject the whole document
    if "progress" in fields:
        fields["progress"] = float(fields["progress"])
    get_db()["Job"].update_one({"_id": job_id}, {"$set": {**fields, "updatedAt": _now()}})


def update_project(project_id, **fields):
    get_db()["Project"].update_one({"_id": project_id}, {"$set": {**fields, "updatedAt": _now()}})


def add_usage_minutes(user_id, minutes, project_id=None, project_title=None):
    """
    Charge speech minutes. The plan's own minutes go first (monthlyUsageMinutes); whatever they
    can't cover comes off the bought minute packs (topupMinutes), which never reset.
    """
    database = get_db()
    minutes = float(minutes)
    inc = {"monthlyUsageMinutes": minutes}
    fields = {"updatedAt": _now()}
    user = database["User"].find_one({"_id": user_id})
    if user and user.get("role") != "admin":
        allowance = _plan_allowance(database, user)
        if allowance["new_month"]:
            # a new month the API hasn't reset yet: reset it here the same way, or the API's lazy
            # reset would wipe this charge along with last month's usage
            inc = {}
            fields.update({"monthlyUsageMinutes": 0.0, "bonusMinutes": 0.0, "usageResetAt": _now()})
        from_topup = min(max(minutes - allowance["plan_left"], 0.0), allowance["topup"])
        if inc:
            inc["monthlyUsageMinutes"] = minutes - from_topup
        else:
            fields["monthlyUsageMinutes"] = minutes - from_topup
        if from_topup > 0:
            inc["topupMinutes"] = -from_topup
    update = {"$set": fields}
    if inc:
        update["$inc"] = inc
    database["User"].update_one({"_id": user_id}, update)
    # one row per charge so the customer's Usage page can show where the minutes went.
    # It's only a history: a failed insert must never fail the transcription.
    try:
        database["UsageEvent"].insert_one({
            "_id": str(uuid.uuid4()),
            "userId": user_id,
            "projectId": project_id,
            "projectTitle": project_title,
            "kind": "transcription",
            "minutes": float(minutes),
            "createdAt": _now(),
        })
    except Exception as err:  # noqa: BLE001
        print(f"usage event not saved: {err}")


class QuotaError(RuntimeError):
    """The video is longer than the minutes the user has left. The message is shown as is."""


# Same fallback as the API when the plan row is missing: the free plan's 2 one-time minutes
_TRIAL_FALLBACK = {"minutesPerMonth": 2, "trialDays": None}


def _plan_allowance(database, user):
    """
    What the user can still spend, split the way it is charged: the plan's monthly minutes
    (plus an admin's bonus) first, then bought minute packs. Mirrors currentUsage() in the API:
    paid plans reset each calendar month, the free plan's minutes are a one-time sign-up credit,
    and packs (topupMinutes) never reset.
    """
    plan = database["Plan"].find_one({"code": user.get("plan") or "free"}) or _TRIAL_FALLBACK

    used = float(user.get("monthlyUsageMinutes") or 0)
    bonus = float(user.get("bonusMinutes") or 0)
    # the free plan's minutes (trial or not) are a one-time credit given at sign-up: never reset
    one_time = (user.get("plan") or "free") == "free"
    reset_at = user.get("usageResetAt")
    now = datetime.now(timezone.utc)
    new_month = bool(not one_time and reset_at and (reset_at.year, reset_at.month) != (now.year, now.month))
    if new_month:
        used, bonus = 0.0, 0.0  # a new month the API hasn't reset yet (the reset clears the bonus too)

    plan_left = max(float(plan.get("minutesPerMonth") or 0) + bonus - used, 0.0)
    topup = max(float(user.get("topupMinutes") or 0), 0.0)
    return {"plan_left": plan_left, "topup": topup, "new_month": new_month}


def minutes_left(user_id):
    """Speech minutes the user can still spend: the plan's minutes left plus bought minute packs."""
    database = get_db()
    user = database["User"].find_one({"_id": user_id})
    if not user:
        return 0.0
    if user.get("role") == "admin":
        return float("inf")
    allowance = _plan_allowance(database, user)
    return allowance["plan_left"] + allowance["topup"]


def get_setting(key):
    """An admin setting saved by the web app (Setting row, JSON text), or {} when unset / unreadable."""
    try:
        row = get_db()["Setting"].find_one({"_id": key})
        value = json.loads(row["value"]) if row and row.get("value") else {}
        return value if isinstance(value, dict) else {}
    except Exception as err:  # noqa: BLE001 - a bad setting must never stop a job
        print(f"[Worker] Could not read setting {key!r}: {err}")
        return {}


def put_setting(key, value):
    """Save a setting the way Prisma stores it (value is JSON text)."""
    get_db()["Setting"].update_one(
        {"_id": key},
        {"$set": {"value": json.dumps(value), "updatedAt": _now()}},
        upsert=True,
    )


def queue_job(project_id, job_type, options=None):
    """Queue a new job the way the web app does (Prisma field types: progress Float, attempts Int)."""
    now = _now()
    job_id = str(uuid.uuid4())
    get_db()["Job"].insert_one({
        "_id": job_id,
        "projectId": project_id,
        "type": job_type,
        "status": "queued",
        "progress": 0.0,
        "renderOptions": json.dumps(options) if options is not None else None,
        "attempts": 0,
        "createdAt": now,
        "updatedAt": now,
    })
    return job_id
