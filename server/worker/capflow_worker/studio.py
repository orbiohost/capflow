"""
"CapFlow Studio" engine: faster-whisper large-v3, batched on a GPU.

Runs inside the Modal container (see modal_app.py), so it must not import the worker's
config/db modules. Returns raw Devanagari/native-script text; Hinglish romanization is done
by the local worker afterwards (cheap CPU work, no reason to pay GPU time for it).
"""

# Priming text nudges Whisper towards the right script/style for Indian content
INITIAL_PROMPTS = {
    "hinglish": "Namaste dosto, ye video reels, shorts aur captions ke baare mein hai.",
    "hi": "नमस्ते दोस्तों, यह वीडियो रील्स और कैप्शन के बारे में है।",
}

# 30 s windows decoded in parallel on the GPU. 16 needs ~10 GB with large-v3 float16,
# so it fits the 16 GB T4 Studio runs on as well as a 24 GB L4/A10.
BATCH_SIZE = 16


def load_model(model_path, device="cuda", compute_type="float16"):
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    print(f"[Studio] Loading model from {model_path} ({device}, {compute_type})...")
    return BatchedInferencePipeline(model=WhisperModel(model_path, device=device, compute_type=compute_type))


def transcribe(pipeline, audio, language):
    """
    audio: float32 mono 16 kHz numpy array. language: "auto", "hi", "en", ... or "hinglish".
    Yields {"progress": seconds_done} while decoding, then {"segments": [...], "language": code}.
    """
    whisper_language = None if language == "auto" else ("hi" if language == "hinglish" else language)
    segments_iter, info = pipeline.transcribe(
        audio,
        language=whisper_language,
        initial_prompt=INITIAL_PROMPTS.get(language),
        batch_size=BATCH_SIZE,
        beam_size=1,                       # greedy: much less GPU time, little accuracy loss
        temperature=0.0,
        condition_on_previous_text=False,  # avoids hallucination loops
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=300, speech_pad_ms=200),
        word_timestamps=True,
    )

    segments = []
    for index, seg in enumerate(segments_iter, start=1):
        segments.append({
            "id": f"seg_{index}",
            "start": round(float(seg.start), 2),
            "end": round(float(seg.end), 2),
            "text": seg.text.strip(),
            "words": [
                {
                    "word": w.word.strip(),
                    "start": round(float(w.start), 2),
                    "end": round(float(w.end), 2),
                    "confidence": round(float(w.probability), 2),
                }
                for w in seg.words or []
            ],
        })
        yield {"progress": float(seg.end)}

    yield {"segments": segments, "language": info.language}
