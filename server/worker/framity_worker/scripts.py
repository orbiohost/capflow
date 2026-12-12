"""
Writing-script clean-up for Indic captions.

Whisper (and Cueito's wapi-v1, which is Whisper large-v3) often leaks letters from a related
script into a transcript: Punjabi lines come back in Gurmukhi with a stray Devanagari word
("तेरे ਬੁਲਾਂ") or an Urdu letter glued to a word ("سਾਡੇ"), and Hindi lines pick up Gurmukhi.
fix_script() rewrites those letters into the line's own script so captions read cleanly.
English words (Latin letters) are never touched: code-mixed speech keeps its English.

Devanagari (U+0900) and Gurmukhi (U+0A00) are laid out in parallel Unicode blocks, so most
letters map by a fixed offset of 0x100. A few letters have no exact twin and are mapped to the
nearest sound, and the commonest Arabic-script letters are mapped by sound as well.
"""
import unicodedata

DEVANAGARI, GURMUKHI, ARABIC, LATIN, OTHER = "deva", "guru", "arab", "latn", "other"

# language code -> the script its captions are written in
LANGUAGE_SCRIPT = {"hi": DEVANAGARI, "mr": DEVANAGARI, "ne": DEVANAGARI, "pa": GURMUKHI}

# Devanagari letters whose offset twin is unassigned in Gurmukhi: nearest Gurmukhi spelling
_DEVA_TO_GURU_SPECIAL = {
    "ऋ": "ਰਿ", "ॠ": "ਰੀ", "ष": "ਸ਼", "ऌ": "ਲ", "ृ": "ਿ", "ॄ": "ੀ", "ऍ": "ਐ", "ऑ": "ਔ", "ऎ": "ਏ", "ऒ": "ਓ",
    "ॅ": "ੈ", "ॉ": "ੌ", "ॆ": "ੇ", "ॊ": "ੋ", "ऩ": "ਨ", "ऱ": "ਰ", "ऴ": "ਲ਼", "ः": "", "ॐ": "ੴ", "ड़": "ੜ", "ढ़": "ੜ੍ਹ",
    "।": "।", "॥": "॥",
    # precomposed nukta letters (U+0958..U+095F)
    "क़": "ਕ਼", "ख़": "ਖ਼", "ग़": "ਗ਼", "ज़": "ਜ਼",
    "ड़": "ੜ", "ढ़": "ੜ੍ਹ", "फ़": "ਫ਼", "य़": "ਯ",
}
_GURU_TO_DEVA_SPECIAL = {
    "ੜ": "ड़", "ੴ": "ॐ", "ੰ": "ं", "ੱ": "", "ੵ": "", "ਖ਼": "ख़", "ਗ਼": "ग़", "ਜ਼": "ज़", "ਫ਼": "फ़", "ਲ਼": "ळ", "ਸ਼": "श",
}
# Common Arabic-script (Urdu / Shahmukhi) letters -> Devanagari by sound (then to Gurmukhi if needed)
_ARABIC_TO_DEVA = {
    "ا": "अ", "آ": "आ", "ب": "ब", "پ": "प", "ت": "त", "ٹ": "ट", "ث": "स", "ج": "ज", "چ": "च", "ح": "ह", "خ": "ख़",
    "د": "द", "ڈ": "ड", "ذ": "ज़", "ر": "र", "ڑ": "ड़", "ز": "ज़", "ژ": "ज़", "س": "स", "ش": "श", "ص": "स", "ض": "ज़",
    "ط": "त", "ظ": "ज़", "ع": "अ", "غ": "ग़", "ف": "फ़", "ق": "क़", "ک": "क", "ك": "क", "گ": "ग", "ل": "ल", "م": "म",
    "ن": "न", "ں": "ं", "و": "व", "ہ": "ह", "ھ": "ह", "ه": "ह", "ء": "", "ی": "य", "ي": "य", "ے": "े",
}


def char_script(ch):
    cp = ord(ch)
    if 0x0900 <= cp <= 0x097F or 0xA8E0 <= cp <= 0xA8FF:
        return DEVANAGARI
    if 0x0A00 <= cp <= 0x0A7F:
        return GURMUKHI
    if 0x0600 <= cp <= 0x06FF or 0x0750 <= cp <= 0x077F or 0xFB50 <= cp <= 0xFEFF:
        return ARABIC
    if ch.isalpha() and cp < 0x0250:
        return LATIN
    return OTHER


def _assigned(cp):
    try:
        unicodedata.name(chr(cp))
        return True
    except ValueError:
        return False


def _deva_to_guru(ch):
    if ch in _DEVA_TO_GURU_SPECIAL:
        return _DEVA_TO_GURU_SPECIAL[ch]
    cp = ord(ch)
    if 0x0900 <= cp <= 0x097F and _assigned(cp + 0x100):
        return chr(cp + 0x100)
    return ch


def _guru_to_deva(ch):
    if ch in _GURU_TO_DEVA_SPECIAL:
        return _GURU_TO_DEVA_SPECIAL[ch]
    cp = ord(ch)
    if 0x0A00 <= cp <= 0x0A7F and _assigned(cp - 0x100):
        return chr(cp - 0x100)
    return ch


def _convert_char(ch, target):
    src = char_script(ch)
    if src == target or src in (LATIN, OTHER):
        return ch
    if src == ARABIC:
        deva = _ARABIC_TO_DEVA.get(ch)
        if deva is None:
            return ch
        return "".join(_deva_to_guru(c) for c in deva) if target == GURMUKHI else deva
    if src == DEVANAGARI and target == GURMUKHI:
        return _deva_to_guru(ch)
    if src == GURMUKHI and target == DEVANAGARI:
        return _guru_to_deva(ch)
    return ch


def _counts(text):
    counts = {}
    for ch in text:
        s = char_script(ch)
        if s in (DEVANAGARI, GURMUKHI, ARABIC):
            counts[s] = counts.get(s, 0) + 1
    return counts


def dominant_script(text):
    """The Indic/Arabic script most of the letters in text are written in, or None."""
    counts = _counts(text)
    return max(counts, key=counts.get) if counts else None


def fix_script(text, language=None):
    """
    Rewrite stray Devanagari / Gurmukhi / Arabic letters into the line's script.
    The target is the language's script (Punjabi -> Gurmukhi, Hindi -> Devanagari) or, when the
    language doesn't say, whichever of Devanagari / Gurmukhi most of the line already uses.
    Arabic-script lines (Urdu) are left as they are.
    """
    if not text:
        return text
    target = LANGUAGE_SCRIPT.get(language)
    counts = _counts(text)
    if not counts:
        return text
    if target is None:
        target = dominant_script(text)
        if target not in (DEVANAGARI, GURMUKHI):
            return text  # an Urdu / Arabic line: nothing to fix
    if all(s == target for s in counts):
        return text
    return "".join(_convert_char(ch, target) for ch in text)


def fix_segments(segments, language=None):
    """fix_script() over segment text and every word, timing unchanged."""
    out = []
    for seg in segments:
        lang = seg.get("language") or language
        out.append({
            **seg,
            "text": fix_script(seg.get("text", ""), lang),
            "words": [{**w, "word": fix_script(w["word"], lang)} for w in seg.get("words", [])],
        })
    return out
