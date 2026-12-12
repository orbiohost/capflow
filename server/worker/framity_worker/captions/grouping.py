"""
Split a transcript into on-screen captions and lines.
Mirrors server/shared/src/grouping.js so the editor preview matches the render.
"""
import re

PROFANITY = {
    "fuck", "fucking", "fucked", "fucker", "shit", "shitty", "bitch",
    "asshole", "bastard", "damn", "crap", "dick", "pussy", "cunt",
}

PAUSE_BREAK_SECONDS = 0.65
MIN_CAPTION_SECONDS = 0.1


def mask_profanity(word):
    if re.sub(r"[^a-z0-9]", "", word.lower()) not in PROFANITY:
        return word
    if len(word) <= 2:
        return "*" * len(word)
    return word[0] + "*" * (len(word) - 2) + word[-1]


def clean_word(raw_word, style):
    word = raw_word.strip()
    if style.get("profanityFilter"):
        word = mask_profanity(word)
    if style.get("hidePunctuation"):
        word = re.sub(r"[.,/#!$%^&*;:{}=\-_`~()?]", "", word)
    if style.get("uppercase"):
        word = word.upper()
    return word


def _flatten_words(raw_segments):
    """All words in order, with timings forced to never run backwards
    (Whisper often emits overlapping timestamps, which stacked captions on screen)."""
    words = []
    prev_start = 0.0
    for segment in raw_segments:
        for w in segment.get("words") or []:
            raw = (w.get("word") or "").strip()
            if not raw:
                continue
            start = max(float(w.get("start") or 0), prev_start)
            end = max(float(w.get("end") or 0), start)
            prev_start = start
            words.append({"raw": raw, "start": start, "end": end})
    return words


def _num(style, key, default):
    try:
        return max(0.0, float(style.get(key, default) if style.get(key) is not None else default))
    except (TypeError, ValueError):
        return default


def group_captions(raw_segments, style):
    """Regroup Whisper segments into captions that respect the style's word/char/line limits."""
    max_words = int(style["maxWordsPerLine"]) * int(style["maxLines"])
    max_chars = int(style["maxCharsPerLine"]) * int(style["maxLines"])
    pause_split = _num(style, "pauseSplit", PAUSE_BREAK_SECONDS)
    min_duration = _num(style, "minDuration", 0)
    linger = _num(style, "linger", 0)

    captions = []
    current = []
    current_chars = 0

    def close_caption():
        nonlocal current, current_chars
        if current:
            last = current[-1]
            captions.append({
                "id": f"seg_{len(captions) + 1}",
                "start": round(current[0]["start"], 2),
                "end": round(max(last["end"], last["start"] + MIN_CAPTION_SECONDS), 2),
                "text": " ".join(w["word"] for w in current),
                "words": current,
                "_sentence_end": bool(re.search(r"[.!?।]", current[-1].get("raw", ""))),
            })
        current = []
        current_chars = 0

    words = _flatten_words(raw_segments)
    for i, w in enumerate(words):
        text = clean_word(w["raw"], style)
        if text:
            current.append({"word": text, "start": w["start"], "end": w["end"], "raw": w["raw"]})
            current_chars += len(text) + 1

        next_word = words[i + 1] if i + 1 < len(words) else None
        # । is the Devanagari full stop (danda)
        ends_sentence = (style["splitOnPunctuation"] and bool(re.search(r"[.!?।]", w["raw"]))) or (
            bool(style.get("splitOnComma")) and bool(re.search(r"[,;:،]$", w["raw"]))
        )
        long_pause = pause_split > 0 and next_word is not None and next_word["start"] - w["end"] > pause_split

        if ends_sentence or long_pause or next_word is None or len(current) >= max_words or current_chars >= max_chars:
            close_caption()

    # A lone word joins the caption before it (same sentence, no real pause, a little room left)
    if style.get("avoidOrphans"):
        i = len(captions) - 1
        while i > 0:
            cap, prev = captions[i], captions[i - 1]
            chars = len(prev["text"]) + 1 + len(cap["text"])
            if (
                len(cap["words"]) == 1 and not prev["_sentence_end"] and cap["start"] - prev["end"] <= 0.4
                and len(prev["words"]) + 1 <= max_words + 1 and chars <= max_chars * 1.15
            ):
                prev["words"] = prev["words"] + cap["words"]
                prev["text"] = f'{prev["text"]} {cap["text"]}'
                prev["end"] = cap["end"]
                prev["_sentence_end"] = cap["_sentence_end"]
                captions.pop(i)
            i -= 1

    # Timing: a minimum time on screen, and a short hold after the last word
    for i, caption in enumerate(captions):
        next_start = captions[i + 1]["start"] if i + 1 < len(captions) else float("inf")
        wanted = max(caption["end"] + linger, caption["start"] + min_duration)
        if wanted > caption["end"]:
            caption["end"] = round(min(wanted, next_start), 2)

    # A caption must disappear before the next one appears
    for caption, following in zip(captions, captions[1:]):
        if caption["end"] > following["start"]:
            caption["end"] = max(caption["start"], following["start"])

    for caption in captions:
        caption.pop("_sentence_end", None)
        for w in caption["words"]:
            w.pop("raw", None)
    return captions


def split_into_lines(words, max_words_per_line, max_chars_per_line):
    """Word indices for each display line of a caption."""
    lines = []
    line = []
    line_chars = 0
    for index, w in enumerate(words):
        length = len(w["word"])
        too_many_words = len(line) >= max(1, max_words_per_line)
        too_long = bool(line) and line_chars + 1 + length > max_chars_per_line
        if too_many_words or too_long:
            lines.append(line)
            line = []
            line_chars = 0
        line.append(index)
        line_chars += (1 if line_chars else 0) + length
    if line:
        lines.append(line)
    return lines
