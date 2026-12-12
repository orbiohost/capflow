"""
Phonetic transliteration from Devanagari (Hindi) to Roman script (Hinglish),
spelled the way people actually type it: "नमस्ते दोस्तों, आज हम बात करेंगे" -> "namaste doston, aaj ham baat karenge".

Mirrors client/src/features/editor/transliteration.js — keep the two in sync.
"""
import re
import unicodedata

NUKTA = "़"
HALANT = "्"
NASALS = ("ं", "ँ")  # anusvara, chandrabindu
VISARGA = "ः"
LABIALS = ("p", "ph", "b", "bh", "m")

CONSONANTS = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "v", "ळ": "l",
    "श": "sh", "ष": "sh", "स": "s", "ह": "h",
}

# Consonant + nukta (क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़)
NUKTA_CONSONANTS = {"क": "q", "ख": "kh", "ग": "gh", "ज": "z", "ड": "d", "ढ": "dh", "फ": "f", "य": "y"}

VOWELS = {
    "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
    "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
}

MATRAS = {
    "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
    "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
}

# Common words whose everyday Hinglish spelling doesn't follow the rules
WORD_OVERRIDES = {
    unicodedata.normalize("NFD", hindi): roman
    for hindi, roman in {
        "में": "mein", "नहीं": "nahi", "नही": "nahi", "हूँ": "hoon", "हूं": "hoon",
        "यह": "ye", "वह": "wo", "वो": "wo", "क्यों": "kyun", "क्यूँ": "kyun", "क्यूं": "kyun",
        "चाहिए": "chahiye", "चाहिये": "chahiye",
    }.items()
}


def _parse_units(word):
    """Split a Devanagari word into syllable units: {cons, vowel, independent, nasal, visarga}."""
    units = []
    i = 0
    n = len(word)
    while i < n:
        char = word[i]
        nxt = word[i + 1] if i + 1 < n else ""

        if char in CONSONANTS:
            cons = CONSONANTS[char]
            if nxt == NUKTA:
                cons = NUKTA_CONSONANTS.get(char, cons)
                i += 1
                nxt = word[i + 1] if i + 1 < n else ""
            unit = {"cons": cons, "base": char, "vowel": "a", "schwa": True}
            if nxt == HALANT:
                unit.update(vowel=None, schwa=False)
                i += 1
            elif nxt in MATRAS:
                unit.update(vowel=MATRAS[nxt], schwa=False)
                i += 1
        elif char in VOWELS:
            unit = {"cons": "", "vowel": VOWELS[char], "independent": True}
        elif char in MATRAS:
            unit = {"cons": "", "vowel": MATRAS[char]}
        elif char in NASALS and units:
            units[-1]["nasal"] = True
            i += 1
            continue
        elif char == VISARGA and units:
            units[-1]["visarga"] = True
            i += 1
            continue
        else:
            i += 1  # stray nukta / halant / unknown sign
            continue

        nxt = word[i + 1] if i + 1 < n else ""
        if nxt in NASALS:
            unit["nasal"] = True
            i += 1
        elif nxt == VISARGA:
            unit["visarga"] = True
            i += 1
        units.append(unit)
        i += 1
    return units


def _delete_schwas(units):
    """Drop the inherent "a" that isn't pronounced in Hindi: final (कमल -> kamal) and medial VC_CV (करना -> karna)."""
    def deletable(u):
        return u.get("schwa") and not u.get("nasal") and not u.get("visarga")

    # A nasalised syllable already ends in a consonant sound: ज़िंदगी -> zindagi, not zindgi
    def has_open_vowel(u):
        return u["vowel"] is not None and not u.get("nasal")

    last = len(units) - 1
    if last > 0 and deletable(units[last]):
        # Keep it after a conjunct ending in र/य/व: मित्र -> mitra, सत्य -> satya
        after_conjunct = units[last - 1]["vowel"] is None and units[last].get("base") in ("र", "य", "व")
        if not after_conjunct:
            units[last]["vowel"] = None

    for i in range(last - 1, 0, -1):
        nxt = units[i + 1]
        if deletable(units[i]) and has_open_vowel(units[i - 1]) and nxt["cons"] and nxt["vowel"] is not None:
            units[i]["vowel"] = None


def _spell_vowel(units, i):
    """Hinglish vowel spelling: आ is doubled only in closed syllables, final ई/ऊ are shortened."""
    unit = units[i]
    is_final = i == len(units) - 1
    nxt = units[i + 1] if not is_final else None
    closed = nxt is None or (nxt["cons"] and nxt["vowel"] is None)

    if unit["vowel"] == "aa":
        if is_final:
            if unit.get("independent"):
                return "aa"
            return "aa" if unit.get("nasal") and i == 0 else "a"  # हाँ -> haan, कहाँ -> kahan, का -> ka
        return "aa" if closed or unit.get("nasal") or unit.get("independent") else "a"  # बात -> baat, पानी -> pani
    if is_final and not unit.get("independent"):
        if unit["vowel"] == "ee":
            return "i"  # की -> ki, भी -> bhi
        if unit["vowel"] == "oo":
            return "oo" if unit.get("nasal") else "u"  # तू -> tu
    return unit["vowel"]


def _transliterate_word(word):
    if word in WORD_OVERRIDES:
        return WORD_OVERRIDES[word]

    units = _parse_units(word)
    _delete_schwas(units)

    out = []
    for i, unit in enumerate(units):
        prev = units[i - 1] if i > 0 else None
        nxt = units[i + 1] if i + 1 < len(units) else None
        cons = unit["cons"]
        base = unit.get("base")

        if base == "ज" and unit["vowel"] is None and nxt and nxt.get("base") == "ञ":
            cons = "g"  # ज्ञ -> gy (ज्ञान -> gyaan)
        elif base == "ञ" and prev and prev.get("base") == "ज" and prev["vowel"] is None:
            cons = "y"
        elif base == "च" and unit["vowel"] is None and nxt and nxt.get("base") == "छ":
            cons = "c"  # च्छ -> cch (अच्छा -> accha)
        elif base == "छ" and ((prev and prev.get("base") == "च") or (unit["vowel"] is None and nxt is None)):
            cons = "ch"  # कुछ -> kuch

        out.append(cons)
        if unit["vowel"] is not None:
            out.append(_spell_vowel(units, i))
        if unit.get("nasal"):
            out.append("m" if nxt and nxt["cons"] in LABIALS else "n")
        if unit.get("visarga"):
            out.append("h")
    return "".join(out)


def devanagari_to_hinglish(text):
    """
    Convert Devanagari text into natural conversational Hinglish (Roman alphabet).
    Non-Devanagari text (English words, punctuation, emoji) passes through untouched.
    """
    if not text:
        return text or ""

    text = unicodedata.normalize("NFD", text)  # precomposed nukta letters (क़) -> base + nukta
    text = re.sub("[‌‍]", "", text)
    text = re.sub("[।॥]", ".", text)
    text = re.sub("[०-९]", lambda m: str(ord(m.group()) - 0x0966), text)
    return re.sub("[ऀ-ॿ]+", lambda m: _transliterate_word(m.group()), text)
