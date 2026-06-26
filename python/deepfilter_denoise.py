"""deepfilter_denoise.py — DeepFilterNet3 audio enhancement script.

Usage:
    python deepfilter_denoise.py <inputAudioPath> <outputAudioPath> [strength]

DeepFilterNet3 weights are downloaded automatically on first run.
Outputs {"success": true} to stdout on completion.
"""

import sys
import json


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: deepfilter_denoise.py <inputAudioPath> <outputAudioPath> [strength]"}))
        sys.exit(1)

    input_path, output_path = sys.argv[1], sys.argv[2]

    try:
        from df.enhance import enhance, init_df, load_audio, save_audio
    except ImportError:
        print(json.dumps({"error": "DeepFilterNet not installed. Run: pip install deepfilternet"}))
        sys.exit(1)

    print("PROGRESS:10", file=sys.stderr, flush=True)

    model, df_state, _ = init_df()  # auto-downloads DeepFilterNet3 weights on first run
    print("PROGRESS:40", file=sys.stderr, flush=True)

    audio, _ = load_audio(input_path, sr=df_state.sr())
    print("PROGRESS:60", file=sys.stderr, flush=True)

    enhanced = enhance(model, df_state, audio)
    print("PROGRESS:90", file=sys.stderr, flush=True)

    save_audio(output_path, enhanced, df_state.sr())
    print("PROGRESS:100", file=sys.stderr, flush=True)

    print(json.dumps({"success": True, "outputPath": output_path}))


if __name__ == "__main__":
    main()
