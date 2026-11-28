"""
Caption translation between Hindi, Hinglish and English, fully offline.

Text is translated per caption segment with a local NLLB-200 model (CTranslate2), then the
translated words are re-timed onto the time the original words were spoken, so pauses and
pacing survive the translation even though word order and word count change.
"""
import os
import re
from functools import lru_cache
from pathlib import Path

from .config import TRANSLATION_DEVICE, TRANSLATION_MODEL
from .hinglish import devanagari_to_hinglish

DEVANAGARI_RE = re.compile(r"[ऀ-ॿ]")
NLLB_CODES = {"hi": "hin_Deva", "en": "eng_Latn"}
TARGETS = ("en", "hi", "hinglish")
BATCH_SIZE = 16


@lru_cache(maxsize=1)
def _load():
    import ctranslate2
    import sentencepiece as spm
    from huggingface_hub import snapshot_download

    print("[Worker] Loading caption translation model...")
    # A plain folder (not the symlinked HF cache): Windows can't create symlinks without Developer Mode
    hf_home = Path(os.environ.get("HF_HOME") or Path.home() / ".cache" / "huggingface")
    path = snapshot_download(TRANSLATION_MODEL, local_dir=hf_home / "capflow" / TRANSLATION_MODEL.replace("/", "--"))
    translator = ctranslate2.Translator(path, device=TRANSLATION_DEVICE, compute_type="int8")
    tokenizer = spm.SentencePieceProcessor(model_file=os.path.join(path, "sentencepiece.bpe.model"))
    return translator, tokenizer


def preload():
    _load()


def translate_texts(texts, source, target):
    """Translate a list of strings. source/target are "hi" or "en"."""
    translator, tokenizer = _load()
    src_code, tgt_code = NLLB_CODES[source], NLLB_CODES[target]
    results = []
    for i in range(0, len(texts), BATCH_SIZE):
        batch = texts[i:i + BATCH_SIZE]
        # NLLB input: [source language code] pieces </s>; output starts with the target code
        tokens = [[src_code] + tokenizer.encode(text, out_type=str) + ["</s>"] for text in batch]
        translated = translator.translate_batch(
            tokens,
            target_prefix=[[tgt_code]] * len(batch),
            beam_size=4,
            max_decoding_length=256,
            repetition_penalty=1.1,
        )
        for item in translated:
            pieces = [p for p in item.hypotheses[0] if p != tgt_code]
            results.append(_tidy(tokenizer.decode(pieces)))
    return results


def _tidy(text):
    """Undo tokenizer-style spacing the model sometimes emits: "wasn 't" -> "wasn't", "word ," -> "word,"."""
    text = re.sub(r"\s+([,.!?;:।%)\]])", r"\1", text)
    text = re.sub(r"([(\[])\s+", r"\1", text)
    text = re.sub(r"(\w) '(t|s|re|ve|ll|d|m)\b", r"\1'\2", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def segment_language(text, project_language):
    """What a segment is written in: "hi" (Devanagari), "hinglish" (Roman Hindi) or "en"."""
    if DEVANAGARI_RE.search(text):
        return "hi"
    return "hinglish" if project_language == "hinglish" else "en"


def translate_segments(segments, target, project_language="auto", on_progress=None):
    """
    Return new segments with every caption in `target` ("en", "hi" or "hinglish").
    Timing comes from the original words; ids and segment boundaries are kept.
    """
    if target not in TARGETS:
        raise ValueError(f"Unsupported translation target: {target}")
    target_text_lang = "en" if target == "en" else "hi"

    # Group the work: which segments need machine translation, from which language
    jobs = {"hi": [], "en": []}
    plan = []
    for index, seg in enumerate(segments):
        text = (seg.get("text") or " ".join(w["word"] for w in seg.get("words", []))).strip()
        source = segment_language(text, project_language)
        source_text_lang = "en" if source == "en" else "hi"
        if not text:
            plan.append((index, None, None))
        elif source_text_lang == target_text_lang and source != "hinglish":
            plan.append((index, "keep", text))       # already in the right language
        elif source == "hinglish" and target != "en":
            # Roman Hindi -> Devanagari: the model reads it best as Latin-script input
            jobs["en"].append((index, text))
            plan.append((index, "mt", None))
        else:
            jobs[source_text_lang].append((index, text))
            plan.append((index, "mt", None))

    translated = {}
    done, total = 0, max(1, sum(len(v) for v in jobs.values()))
    for source_lang, items in jobs.items():
        if not items:
            continue
        for start in range(0, len(items), BATCH_SIZE):
            chunk = items[start:start + BATCH_SIZE]
            outputs = translate_texts([t for _, t in chunk], source_lang, target_text_lang)
            for (index, _), output in zip(chunk, outputs):
                translated[index] = output
            done += len(chunk)
            if on_progress:
                on_progress(done / total)

    result = []
    for index, action, kept_text in plan:
        seg = segments[index]
        if action is None:
            result.append(seg)
            continue
        if action == "keep":
            if target != "hinglish":
                result.append(seg)  # already in the target language: keep it untouched
                continue
            # Hindi -> Hinglish is a script change only: transliterate word by word, timing unchanged
            words = [{**w, "word": devanagari_to_hinglish(w["word"]).strip() or w["word"]} for w in seg["words"]]
            result.append({**seg, "text": devanagari_to_hinglish(kept_text).strip(), "words": words})
            continue
        text = translated[index]
        if target == "hinglish":
            text = devanagari_to_hinglish(text).strip()
        result.append({**seg, "text": text, "words": retime_words(seg, text)})
    return result


def retime_words(segment, text):
    """
    Spread the translated words over the time the original words were spoken,
    weighted by word length, so silences inside the segment stay silent.
    """
    tokens = text.split()
    if not tokens:
        return []
    intervals = [(float(w["start"]), max(float(w["end"]), float(w["start"]) + 0.05)) for w in segment.get("words", [])]
    if not intervals:
        intervals = [(float(segment["start"]), max(float(segment["end"]), float(segment["start"]) + 0.1))]
    intervals.sort()
    spoken = sum(end - start for start, end in intervals)

    def time_at(fraction):
        """(time, index of the spoken interval it falls in) at this fraction of the speech."""
        remaining = fraction * spoken
        for index, (start, end) in enumerate(intervals):
            if remaining <= end - start + 1e-9:
                return start + remaining, index
            remaining -= end - start
        return intervals[-1][1], len(intervals) - 1

    weights = [len(t) + 1 for t in tokens]
    total = float(sum(weights))
    words, before = [], 0.0
    for token, weight in zip(tokens, weights):
        (start, first), (end, last) = time_at(before / total), time_at((before + weight) / total)
        if last != first:
            end = intervals[first][1]  # a word never stretches across a pause
        before += weight
        words.append({"word": token, "start": round(start, 2), "end": round(max(end, start + 0.05), 2)})
    return words
