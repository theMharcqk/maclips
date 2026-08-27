#!/usr/bin/env python3
"""Optional WhisperX transcription worker. Used automatically when `import whisperx` works."""
import json
import sys
from pathlib import Path

def main():
    if len(sys.argv) < 3:
        print("usage: whisperx_worker.py audio.wav out.json", file=sys.stderr)
        sys.exit(2)
    audio, out = sys.argv[1], sys.argv[2]
    import whisperx

    device = "cuda" if _cuda() else "cpu"
    # Multilingual "small" handles diverse English accents better than small.en.
    model = whisperx.load_model("small", device, compute_type="float16" if device == "cuda" else "int8")
    result = model.transcribe(audio, batch_size=16 if device == "cuda" else 4, language="en")
    align_model, metadata = whisperx.load_align_model(language_code=result.get("language", "en"), device=device)
    aligned = whisperx.align(result["segments"], align_model, metadata, audio, device)
    words = []
    for word in aligned.get("word_segments", []):
        text = str(word.get("word", "")).strip()
        if not text:
            continue
        words.append({"text": text, "start": float(word.get("start", 0)), "end": float(word.get("end", 0))})
    payload = {
        "sourceId": Path(out).stem,
        "engine": f"whisperx:{device}",
        "language": result.get("language", "en"),
        "text": " ".join(w["text"] for w in words),
        "words": words,
        "createdAt": __import__("datetime").datetime.utcnow().isoformat() + "Z",
    }
    Path(out).write_text(json.dumps(payload), encoding="utf8")


def _cuda():
    try:
        import torch
        return bool(torch.cuda.is_available())
    except Exception:
        return False


if __name__ == "__main__":
    main()
