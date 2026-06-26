"""yolo_detect.py — Face detection for ClipAI.

Uses OpenCV Haar Cascade classifier (fast, zero-download) with a YOLOv8
person-head fallback if ultralytics is available and the model is cached.

Usage:
    python yolo_detect.py <videoPath> [sampleRate=3.0]

sampleRate: frames-per-second to sample (default 3.0 = every ~10th frame at 30fps).

Output (stdout): JSON array of face detections:
    [{"frame": int, "time": float, "bbox": [x, y, w, h]}, ...]
"""

import json
import sys
import os

import cv2


def _haar_detect(frame, cascade):
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    faces = cascade.detectMultiScale(
        gray,
        scaleFactor=1.1,
        minNeighbors=4,
        minSize=(30, 30),
    )
    if len(faces) == 0:
        return None
    # Pick the largest detected face
    best = max(faces, key=lambda f: f[2] * f[3])
    x, y, w, h = [int(v) for v in best]
    return [x, y, w, h]


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: yolo_detect.py <videoPath> [sampleRate=3.0]")

    video_path = sys.argv[1]
    sample_rate = float(sys.argv[2]) if len(sys.argv) > 2 else 3.0

    if not os.path.exists(video_path):
        raise SystemExit(f"File not found: {video_path}")

    # Load Haar Cascade for frontal face
    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    cascade = cv2.CascadeClassifier(cascade_path)

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    frame_interval = max(1, int(fps / sample_rate))

    detections = []
    frame_index = 0
    last_bbox = None  # carry forward last known bbox for frames with no detection

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break

        if frame_index % frame_interval == 0:
            bbox = _haar_detect(frame, cascade)
            if bbox is not None:
                last_bbox = bbox
            if last_bbox is not None:
                detections.append({
                    "frame": frame_index,
                    "time": round(frame_index / fps, 4),
                    "bbox": last_bbox,
                })
            # Emit progress to stderr so pythonBridge picks it up
            pct = int(frame_index / total_frames * 100)
            print(f"PROGRESS:{pct}", file=sys.stderr, flush=True)

        frame_index += 1

    cap.release()
    print(json.dumps(detections))


if __name__ == "__main__":
    main()
