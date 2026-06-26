import json
import sys
import uuid
from pathlib import Path

import demucs.api
import torchaudio


def progress_callback(info):
    if "audio_length" in info and "segment_offset" in info:
        audio_length = info["audio_length"]
        segment_offset = info["segment_offset"]
        if audio_length > 0:
            pct = int((segment_offset / audio_length) * 100)
            pct = max(0, min(100, pct))
            print(f"PROGRESS:{pct}", file=sys.stderr)
            sys.stderr.flush()


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Usage: demucs_separate.py audioPath outputDir")

    audio_path = sys.argv[1]
    output_dir = Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)

    separator = demucs.api.Separator(model="htdemucs", callback=progress_callback)
    separator.load_model()
    origin, separated = separator.separate_audio_file(audio_path)

    vocals = separated["vocals"]
    vocals_path = output_dir / f"{uuid.uuid4()}_vocals.wav"
    torchaudio.save(str(vocals_path), vocals.cpu(), origin.samplerate)

    # Sum remaining stems (drums, bass, other) to construct the instrumental
    instrumental = separated["drums"] + separated["bass"] + separated["other"]
    instrumental_path = output_dir / f"{uuid.uuid4()}_no_vocals.wav"
    torchaudio.save(str(instrumental_path), instrumental.cpu(), origin.samplerate)

    print(json.dumps({
        "vocalsPath": str(vocals_path),
        "instrumentalPath": str(instrumental_path)
    }))


if __name__ == "__main__":
    main()
