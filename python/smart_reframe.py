"""smart_reframe.py — Smart aspect-ratio reframing for ClipAI.

Uses OpenCV Haar Cascade face detection to find & track face positions across
sampled frames, smooths the crop-box trajectory, then runs ffmpeg to produce the
reframed video.

Usage:
    python smart_reframe.py <inputPath> <outputPath> <targetAspect>

targetAspect: '9:16' | '1:1' | '4:3'

Prints progress to stderr (PROGRESS:NN) and {"success": true} on stdout when done.
"""

import json
import subprocess
import sys
import os

import cv2
import numpy as np


ASPECT_RATIOS = {
    "9:16": (9, 16),
    "1:1": (1, 1),
    "4:3": (4, 3),
}


def detect_faces(video_path: str, sample_rate: float = 3.0):
    """Return list of (frame_index, time_sec, bbox[x,y,w,h]) for each sampled frame."""
    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    cascade = cv2.CascadeClassifier(cascade_path)

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return [], 0, 0, 0.0

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    frame_interval = max(1, int(fps / sample_rate))

    detections = []
    last_cx, last_cy = src_w // 2, src_h // 2
    frame_index = 0

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break
        if frame_index % frame_interval == 0:
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            faces = cascade.detectMultiScale(gray, 1.1, 4, minSize=(30, 30))
            if len(faces) > 0:
                best = max(faces, key=lambda f: f[2] * f[3])
                x, y, w, h = [int(v) for v in best]
                last_cx = x + w // 2
                last_cy = y + h // 2

            detections.append({
                "frame": frame_index,
                "time": round(frame_index / fps, 4),
                "cx": last_cx,
                "cy": last_cy,
            })
            pct = int(frame_index / total_frames * 60)  # first 60% for detection
            print(f"PROGRESS:{pct}", file=sys.stderr, flush=True)

        frame_index += 1

    cap.release()
    return detections, src_w, src_h, fps


def smooth(values, window: int = 15):
    """Moving-average smooth over a list of numeric values."""
    arr = np.array(values, dtype=float)
    kernel = np.ones(window) / window
    return np.convolve(arr, kernel, mode="same").tolist()


def make_crop_filter_expr(keyframes, coord_key, crop_size, max_val):
    """Build nested if(lt(t,...), val, ...) FFmpeg expression."""
    expr = ""
    for k in reversed(keyframes):
        val = max(0.0, min(float(k[coord_key]) - crop_size / 2.0, max_val))
        val_str = f"{val:.2f}"
        if not expr:
            expr = val_str
        else:
            expr = f"if(lt(t,{k['time']:.4f}),{val_str},{expr})"
    return expr if expr else "0"


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: smart_reframe.py inputPath outputPath targetAspect"}))
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    target_aspect = sys.argv[3]

    if target_aspect not in ASPECT_RATIOS:
        print(json.dumps({"error": f"Unknown aspect ratio: {target_aspect}. Use one of {list(ASPECT_RATIOS)}"}))
        sys.exit(1)

    if not os.path.exists(input_path):
        print(json.dumps({"error": f"Input file not found: {input_path}"}))
        sys.exit(1)

    ar_w, ar_h = ASPECT_RATIOS[target_aspect]

    detections, src_w, src_h, fps = detect_faces(input_path)

    # Compute crop dimensions that fit target aspect inside source frame
    # Strategy: fix height to src_h, compute width from aspect; if > src_w, fix width instead
    crop_w = int(src_h * ar_w / ar_h)
    crop_h = src_h
    if crop_w > src_w:
        crop_w = src_w
        crop_h = int(src_w * ar_h / ar_w)
    # Ensure even
    crop_w = crop_w - (crop_w % 2)
    crop_h = crop_h - (crop_h % 2)

    if not detections:
        # Static center crop
        cx_expr = str((src_w - crop_w) // 2)
        cy_expr = str((src_h - crop_h) // 2)
    else:
        # Smooth cx/cy separately
        window = min(15, max(3, len(detections) // 5))
        cx_vals = smooth([d["cx"] for d in detections], window)
        cy_vals = smooth([d["cy"] for d in detections], window)

        keyframes = [
            {"time": d["time"], "cx": cx_vals[i], "cy": cy_vals[i]}
            for i, d in enumerate(detections)
        ]

        # Downsample to max 50 keyframes to stay within FFmpeg filter expression limits
        if len(keyframes) > 50:
            step = len(keyframes) // 50
            keyframes = keyframes[::step][:50]

        cx_expr = make_crop_filter_expr(keyframes, "cx", crop_w, src_w - crop_w)
        cy_expr = make_crop_filter_expr(keyframes, "cy", crop_h, src_h - crop_h)

    vf = f"crop={crop_w}:{crop_h}:{cx_expr}:{cy_expr},scale={crop_w}:{crop_h}"

    print("PROGRESS:70", file=sys.stderr, flush=True)

    ffmpeg_bin = os.environ.get("CLIPAI_FFMPEG_PATH", "ffmpeg")

    proc = subprocess.run(
        [
            ffmpeg_bin, "-y",
            "-i", input_path,
            "-vf", vf,
            "-c:v", "libx264",
            "-preset", "superfast",
            "-c:a", "copy",
            output_path,
        ],
        capture_output=True,
        text=True,
    )

    if proc.returncode != 0:
        print(json.dumps({"error": f"ffmpeg failed: {proc.stderr[-500:]}"}))
        sys.exit(1)

    print("PROGRESS:100", file=sys.stderr, flush=True)
    print(json.dumps({"success": True, "outputPath": output_path}))


if __name__ == "__main__":
    main()
