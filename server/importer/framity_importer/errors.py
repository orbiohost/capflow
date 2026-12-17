"""Turn what yt-dlp and the sites say into a plain reason the user can act on."""
import re


class UserError(Exception):
    """A failure whose message is shown to the user as it is."""


class Cancelled(Exception):
    """The user cancelled the download."""


class Stopping(Exception):
    """The importer is shutting down: the job goes back to the queue."""


# (pattern in the error text, message). First match wins.
_REASONS = [
    (r"drm|protected", "This video is copy-protected, so it can't be downloaded."),
    (r"members[- ]only|join this channel|premium|requires payment|purchase|rental",
     "This video is only for paying members or subscribers. Only free public videos can be downloaded."),
    # before "private": YouTube's bot check says "Sign in to confirm you're not a bot"
    (r"not a bot|http error 429|too many requests|rate[- ]limit|blocked|forbidden|http error 403",
     "{site} refused the download from our server. Download the video yourself and upload the file instead."),
    (r"private|sign in|log ?in|login required|cookies|age[- ]restricted|confirm your age|not available to you|followers",
     "This video is private or needs a login. Only public videos can be downloaded."),
    (r"removed|deleted|no longer available|does not exist|unavailable|not found|http error 404|this content isn.t available",
     "This video was deleted or isn't available."),
    (r"live event|is live|premieres in|upcoming", "Live streams and premieres can't be downloaded until they have ended."),
    (r"unsupported url|no suitable extractor|no video", "This link isn't a single video that can be downloaded. Open the video itself and copy its link."),
    (r"requested format is not available|no video formats", "This video has no downloadable versions."),
]


def plain_reason(error, site_name="The site"):
    if isinstance(error, UserError):
        return str(error)
    text = re.sub(r"\x1b\[[0-9;]*m", "", str(error)).lower()
    for pattern, message in _REASONS:
        if re.search(pattern, text):
            return message.format(site=site_name)
    return "The download failed. Try again, or download the video yourself and upload the file instead."
