"""Which links the importer opens. Keep in step with SITES in api/src/lib/imports.js.

Only these sites' own yt-dlp extractors run (never the generic one, which would open any page),
only for single videos (no channels or playlists), and every address the importer is about to
fetch must resolve to a public IP: otherwise a link could make the server open addresses on its
own private network.
"""
import ipaddress
import re
import socket
from urllib.parse import urlparse

import requests

SITES = {
    "youtube": {
        "name": "YouTube",
        "hosts": ("youtube.com", "youtu.be", "youtube-nocookie.com"),
        "extractors": [r"youtube", r"youtube:clip"],
    },
    "instagram": {"name": "Instagram", "hosts": ("instagram.com",), "extractors": [r"instagram"]},
    "facebook": {"name": "Facebook", "hosts": ("facebook.com", "fb.watch", "fb.com"), "extractors": [r"facebook", r"facebook:reel"]},
    "tiktok": {"name": "TikTok", "hosts": ("tiktok.com",), "extractors": [r"tiktok", r"vm\.tiktok"]},
    "x": {"name": "X", "hosts": ("x.com", "twitter.com"), "extractors": [r"twitter", r"twitter:card"]},
    "vimeo": {"name": "Vimeo", "hosts": ("vimeo.com",), "extractors": [r"vimeo", r"vimeo:ondemand", r"vimeo:review"]},
    "pinterest": {"name": "Pinterest", "hosts": ("pinterest.com", "pin.it"), "extractors": [r"pinterest"]},
}

_PINTEREST_COUNTRY = re.compile(r"^(?:[a-z]{2}\.)?pinterest\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$")


class BlockedLink(Exception):
    """A link (or a redirect, or a media address) the importer refuses to open."""


def site_of_host(host):
    host = (host or "").lower().rstrip(".")
    for site, info in SITES.items():
        if any(host == h or host.endswith("." + h) for h in info["hosts"]):
            return site
    return "pinterest" if _PINTEREST_COUNTRY.match(host) else None


def check_public(url):
    """Raise BlockedLink unless `url` is http(s) and its host resolves only to public addresses."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise BlockedLink(f"not a web address: {url[:100]}")
    try:
        infos = socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as e:
        raise BlockedLink(f"cannot resolve {parsed.hostname}") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if not ip.is_global:
            raise BlockedLink(f"{parsed.hostname} points at a private address")


def check_site_url(url, site):
    """The address must be on the job's own site, and public."""
    host = urlparse(url).hostname
    if site_of_host(host) != site:
        raise BlockedLink(f"{host} is not part of {SITES[site]['name']}")
    check_public(url)


def resolve_short_link(url, site, max_hops=5):
    """Short links (pin.it, fb.watch...) that no extractor knows: follow their redirects one hop
    at a time, each one checked, until a page of the same site. Returns the final address."""
    for _ in range(max_hops):
        check_site_url(url, site)
        res = requests.head(url, allow_redirects=False, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
        location = res.headers.get("location")
        if res.status_code not in (301, 302, 303, 307, 308) or not location:
            return url
        url = requests.compat.urljoin(url, location)
    raise BlockedLink("too many redirects")
