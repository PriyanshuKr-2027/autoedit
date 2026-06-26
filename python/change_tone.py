"""change_tone.py — Audio pitch/tone shifting for ClipAI.

Uses FFmpeg's asetrate + aresample + atempo filter chain to shift pitch while
maintaining speed. This approach works reliably without the rubberband library.

Usage:
    python change_tone.py <inputPath> <outputPath> <toneName>

toneName: 'high' | 'low' | 'very_high' | 'very_low' | 'chipmunk' | 'deep'
    or a numeric semitone count as a string, e.g. '3' or '-5'.

Prints progress to stderr (PROGRESS:NN) and {"success": true} on stdout when done.
"""

import json
import math
import os
import subprocess
import sys

# Named tones mapped to semitone shifts
TONE_PRESETS = {
    "high":       3,
    "very_high":  7,
    "chipmunk":  12,
    "low":       -3,
    "very_low":  -7,
    "deep":     -12,
}

BASE_SAMPLE_RATE = 48000


def semitones_to_rate(semitones: float) -> float:
    """Convert semitones to a sample-rate multiplier (2^(n/12))."""
    return 2.0 ** (semitones / 12.0)


def build_atempo_chain(rate: float) -> str:
    """Build a chain of atempo filters (each must be between 0.5 and 2.0)."""
    filters = []
    remaining = 1.0 / rate  # to compensate for asetrate speed change
    while remaining < 0.5:
        filters.append("atempo=0.5")
        remaining /= 0.5
    while remaining > 2.0:
        filters.append("atempo=2.0")
        remaining /= 2.0
    filters.append(f"atempo={remaining:.6f}")
    return ",".join(filters)


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: change_tone.py inputPath outputPath toneName"}))
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    tone_name = sys.argv[3]

    if not os.path.exists(input_path):
        print(json.dumps({"error": f"Input file not found: {input_path}"}))
        sys.exit(1)

    # Resolve semitones
    if tone_name in TONE_PRESETS:
        semitones = TONE_PRESETS[tone_name]
    else:
        try:
            semitones = float(tone_name)
        except ValueError:
            print(json.dumps({"error": f"Unknown tone: '{tone_name}'. Use a preset name or semitone number."}))
            sys.exit(1)

    rate = semitones_to_rate(semitones)
    new_sample_rate = int(BASE_SAMPLE_RATE * rate)
    atempo_chain = build_atempo_chain(rate)

    # Audio filter: resample → tempo-compensate → resample back to 48kHz
    audio_filter = (
        f"asetrate={new_sample_rate},"
        f"aresample={BASE_SAMPLE_RATE},"
        f"{atempo_chain}"
    )

    print("PROGRESS:10", file=sys.stderr, flush=True)

    ffmpeg_bin = os.environ.get("CLIPAI_FFMPEG_PATH", "ffmpeg")

    cmd = [
        ffmpeg_bin, "-y",
        "-i", input_path,
        "-af", audio_filter,
        "-c:v", "copy",   # copy video stream unchanged
        "-c:a", "aac",
        "-b:a", "192k",
        output_path,
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)

    if result.returncode != 0:
        print(json.dumps({"error": f"ffmpeg tone shift failed: {result.stderr[-500:]}"}))
        sys.exit(1)

    print("PROGRESS:100", file=sys.stderr, flush=True)
    print(json.dumps({"success": True, "outputPath": output_path, "semitones": semitones}))


if __name__ == "__main__":
    main()
