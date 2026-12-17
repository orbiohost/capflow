"""The daily test links: each site's test link (Admin -> Video downloader) is checked once a day,
or when the admin presses "Test now". A site changes its pages often, and this tells the admin
that a site stopped working before users run into it.

The result goes to the Setting "downloader-health" (JSON, read by the API):
  { "requestedAt": iso or null, "ranAt": iso,
    "results": { site: { "ok": bool, "at": iso, "message": str, "title": str } } }
"""
import json
from datetime import datetime, timedelta, timezone

from framity_worker.db import get_db

from framity_importer.errors import plain_reason
from framity_importer.fetch import probe
from framity_importer.sites import SITES

EVERY = timedelta(days=1)


def _read(setting_id):
    row = get_db()["Setting"].find_one({"_id": setting_id})
    try:
        return json.loads(row["value"]) if row else {}
    except (ValueError, TypeError):
        return {}


def _write(value):
    get_db()["Setting"].update_one(
        {"_id": "downloader-health"},
        {"$set": {"value": json.dumps(value), "updatedAt": datetime.now(timezone.utc)}},
        upsert=True,
    )


def _iso(dt):
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse(value):
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def due():
    """True when a test was asked for, or the last one is a day old (and there is a link to test)."""
    links = _read("downloader").get("testLinks") or {}
    if not any(links.values()):
        return False
    health = _read("downloader-health")
    ran = _parse(health.get("ranAt")) if health.get("ranAt") else None
    asked = _parse(health.get("requestedAt")) if health.get("requestedAt") else None
    if asked and (not ran or asked > ran):
        return True
    return not ran or datetime.now(timezone.utc) - ran >= EVERY


def run():
    links = _read("downloader").get("testLinks") or {}
    results = {}
    for site, url in links.items():
        if site not in SITES or not url:
            continue
        at = _iso(datetime.now(timezone.utc))
        try:
            found = probe(url, site)
            results[site] = {"ok": True, "at": at, "message": f"{len(found['options'])} qualities found", "title": found["title"][:120]}
        except Exception as e:  # noqa: BLE001 - every failure is a result to show
            print(f"[importer] test link for {site} failed: {e}")
            results[site] = {"ok": False, "at": at, "message": plain_reason(e, SITES[site]["name"]), "title": ""}
    health = _read("downloader-health")
    # keep requestedAt: it is older than ranAt now, so it is not run again
    _write({"requestedAt": health.get("requestedAt"), "ranAt": _iso(datetime.now(timezone.utc)), "results": results})
    bad = [s for s, r in results.items() if not r["ok"]]
    print(f"[importer] test links: {len(results) - len(bad)} working" + (f", not working: {', '.join(bad)}" if bad else ""))
