"""remove_silence.py — Silence removal for ClipAI.

Detects silent intervals in the audio track using librosa, then builds an
FFmpeg trim+concat filter complex to cut them out of the video.

Usage:
    python remove_silence.py <inputPath> <outputPath> [thresholdDb=-35] [minSilenceDuration=0.5]

thresholdDb       : dB threshold below which audio is considered silent (negative number).
minSilenceDuration: minimum silence duration in seconds to cut (default 0.5).

Prints progress to stderr (PROGRESS:NN) and {"success": true} on stdout when done.
"""

import json
import os
import subprocess
import sys
import tempfile


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: remove_silence.py inputPath outputPath [thresholdDb] [minSilenceDuration]"}))
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    threshold_db = float(sys.argv[3]) if len(sys.argv) > 3 else -35.0
    min_silence_duration = float(sys.argv[4]) if len(sys.argv) > 4 else 0.5

    if not os.path.exists(input_path):
        print(json.dumps({"error": f"Input file not found: {input_path}"}))
        sys.exit(1)

    try:
        import librosa
        import numpy as np
    except ImportError:
        print(json.dumps({"error": "librosa is not installed. Run: pip install librosa"}))
        sys.exit(1)

    print("PROGRESS:5", file=sys.stderr, flush=True)

    # Extract audio to a temporary WAV for librosa analysis
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
        tmp_wav_path = tmp_wav.name

    try:
        ffmpeg_bin = os.environ.get("CLIPAI_FFMPEG_PATH", "ffmpeg")
        proc = subprocess.run(
            [ffmpeg_bin, "-y", "-i", input_path, "-vn", "-ac", "1", "-ar", "22050",
             "-acodec", "pcm_s16le", tmp_wav_path],
            capture_output=True, text=True,
        )
        if proc.returncode != 0:
            print(json.dumps({"error": f"ffmpeg audio extract failed: {proc.stderr[-300:]}"}))
            sys.exit(1)

        print("PROGRESS:20", file=sys.stderr, flush=True)

        # Load and detect non-silent intervals
        y, sr = librosa.load(tmp_wav_path, sr=None, mono=True)
        top_db = abs(threshold_db)  # librosa uses positive dB

        intervals = librosa.effects.split(y, top_db=top_db)

        # Convert to seconds and merge adjacent segments closer than min_silence_duration
        segments = [(float(s) / sr, float(e) / sr) for s, e in intervals]

        if not segments:
            # All silence — just copy the file
            import shutil
            shutil.copy2(input_path, output_path)
            print("PROGRESS:100", file=sys.stderr, flush=True)
            print(json.dumps({"success": True, "outputPath": output_path, "segmentsKept": 0}))
            return

        # Merge segments separated by less than min_silence_duration
        merged = [list(segments[0])]
        for start, end in segments[1:]:
            if start - merged[-1][1] < min_silence_duration:
                merged[-1][1] = end  # extend current segment
            else:
                merged.append([start, end])

        print("PROGRESS:40", file=sys.stderr, flush=True)

        # Probe total video duration
        probe_proc = subprocess.run(
            [ffmpeg_bin, "-v", "quiet", "-show_entries", "format=duration",
             "-of", "json", "-i", input_path],
            capture_output=True, text=True,
        )
        # Use ffprobe for duration
        ffprobe_bin = ffmpeg_bin.replace("ffmpeg", "ffprobe")
        probe_proc = subprocess.run(
            [ffprobe_bin, "-v", "quiet", "-print_format", "json",
             "-show_format", input_path],
            capture_output=True, text=True,
        )
        try:
            info = json.loads(probe_proc.stdout)
            total_duration = float(info["format"]["duration"])
        except Exception:
            total_duration = merged[-1][1] if merged else 0

        # Check if we have a video stream
        probe_streams = subprocess.run(
            [ffprobe_bin, "-v", "quiet", "-print_format", "json",
             "-show_streams", input_path],
            capture_output=True, text=True,
        )
        has_video = False
        has_audio = False
        try:
            streams_info = json.loads(probe_streams.stdout)
            for s in streams_info.get("streams", []):
                if s.get("codec_type") == "video":
                    has_video = True
                if s.get("codec_type") == "audio":
                    has_audio = True
        except Exception:
            has_video = True
            has_audio = True

        print("PROGRESS:50", file=sys.stderr, flush=True)

        # Build FFmpeg filter complex
        filter_parts = []
        concat_v_inputs = []
        concat_a_inputs = []

        for i, (seg_start, seg_end) in enumerate(merged):
            seg_start = max(0.0, seg_start)
            seg_end = min(total_duration, seg_end)
            if seg_end - seg_start < 0.05:
                continue
            if has_video:
                filter_parts.append(
                    f"[0:v]trim=start={seg_start:.4f}:end={seg_end:.4f},"
                    f"setpts=PTS-STARTPTS[v{i}]"
                )
                concat_v_inputs.append(f"[v{i}]")
            if has_audio:
                filter_parts.append(
                    f"[0:a]atrim=start={seg_start:.4f}:end={seg_end:.4f},"
                    f"asetpts=PTS-STARTPTS[a{i}]"
                )
                concat_a_inputs.append(f"[a{i}]")

        n_segs = len(concat_v_inputs) if has_video else len(concat_a_inputs)

        if n_segs == 0:
            import shutil
            shutil.copy2(input_path, output_path)
            print(json.dumps({"success": True, "outputPath": output_path, "segmentsKept": 0}))
            return

        a_flag = ":a=1" if has_audio else ":a=0"
        a_out = "[outa]" if has_audio else ""
        v_flag = "v=1" if has_video else "v=0"

        if has_video and has_audio:
            concat_inputs = "".join(
                f"{concat_v_inputs[i]}{concat_a_inputs[i]}" for i in range(n_segs)
            )
            filter_parts.append(
                f"{concat_inputs}concat=n={n_segs}:{v_flag}{a_flag}[outv]{a_out}"
            )
        elif has_video:
            concat_inputs = "".join(concat_v_inputs)
            filter_parts.append(f"{concat_inputs}concat=n={n_segs}:v=1:a=0[outv]")
        else:
            concat_inputs = "".join(concat_a_inputs)
            filter_parts.append(f"{concat_inputs}concat=n={n_segs}:v=0:a=1[outa]")

        filter_complex = ";".join(filter_parts)

        print("PROGRESS:60", file=sys.stderr, flush=True)

        cmd = [ffmpeg_bin, "-y", "-i", input_path, "-filter_complex", filter_complex]
        if has_video:
            cmd += ["-map", "[outv]"]
        if has_audio:
            cmd += ["-map", "[outa]"]
        cmd += ["-c:v", "libx264", "-preset", "superfast", "-c:a", "aac", output_path]

        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            print(json.dumps({"error": f"ffmpeg concat failed: {result.stderr[-500:]}"}))
            sys.exit(1)

        print("PROGRESS:100", file=sys.stderr, flush=True)
        print(json.dumps({"success": True, "outputPath": output_path, "segmentsKept": n_segs}))

    finally:
        if os.path.exists(tmp_wav_path):
            try:
                os.unlink(tmp_wav_path)
            except Exception:
                pass


if __name__ == "__main__":
    main()
