"""Plain subtitle/transcript files offered for download next to the rendered video."""
import json


def _split_ms(seconds):
    total_ms = max(0, round(seconds * 1000))
    return total_ms // 3_600_000, (total_ms // 60_000) % 60, (total_ms // 1000) % 60, total_ms % 1000


def format_srt_time(seconds):
    h, m, s, ms = _split_ms(seconds)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def format_vtt_time(seconds):
    h, m, s, ms = _split_ms(seconds)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def write_srt(segments, path):
    with open(path, "w", encoding="utf-8") as f:
        for index, seg in enumerate(segments, 1):
            f.write(f"{index}\n{format_srt_time(seg['start'])} --> {format_srt_time(seg['end'])}\n{seg.get('text', '')}\n\n")


def write_vtt(segments, path):
    with open(path, "w", encoding="utf-8") as f:
        f.write("WEBVTT\n\n")
        for seg in segments:
            f.write(f"{format_vtt_time(seg['start'])} --> {format_vtt_time(seg['end'])}\n{seg.get('text', '')}\n\n")


def write_txt(segments, path):
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(seg.get("text", "") for seg in segments))


def write_json(transcript, path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(transcript, f, indent=2)
