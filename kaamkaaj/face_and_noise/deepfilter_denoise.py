"""deepfilter_denoise.py — DeepFilterNet3 audio enhancement script.

Usage:
    python deepfilter_denoise.py <inputAudioPath> <outputAudioPath>

DeepFilterNet3 weights are downloaded automatically on first run.
"""

import sys
from df.enhance import enhance, init_df, load_audio, save_audio


def main():
    if len(sys.argv) < 3:
        print("Usage: deepfilter_denoise.py <inputAudioPath> <outputAudioPath>", file=sys.stderr)
        sys.exit(1)

    input_path, output_path = sys.argv[1], sys.argv[2]

    model, df_state, _ = init_df()  # auto-downloads DeepFilterNet3 weights on first run
    audio, _ = load_audio(input_path, sr=df_state.sr())
    enhanced = enhance(model, df_state, audio)
    save_audio(output_path, enhanced, df_state.sr())


if __name__ == "__main__":
    main()
