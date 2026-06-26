"""
broll_extract.py — Extract b-roll clips from source video using scene detection
Usage: python broll_extract.py <videoPath> <outputDir> <count> [minDuration=2.0] [maxDuration=8.0]
"""

import os
import sys
import json
import uuid
import cv2
import subprocess

# Remove script directory from path to avoid circular import with scenedetect
script_dir = os.path.dirname(os.path.abspath(__file__))
if script_dir in sys.path:
    sys.path.remove(script_dir)
if "" in sys.path:
    sys.path.remove("")

from scenedetect import ContentDetector, detect
from ultralytics import YOLO


def extract_clip(video_path, start, duration, output_path):
    cmd = [
        'ffmpeg', '-y',
        '-ss', f"{start:.3f}",
        '-t', f"{duration:.3f}",
        '-i', video_path,
        '-c:v', 'libx264',
        '-c:a', 'aac',
        '-preset', 'superfast',
        '-crf', '23',
        output_path
    ]
    # Run silently
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def score_scene(video_path, start, duration, model):
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return 0.0
        
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    # Sample at 25%, 50%, and 75% of the scene duration
    sample_offsets = [duration * 0.25, duration * 0.50, duration * 0.75]
    scores = []
    
    for offset in sample_offsets:
        timestamp = start + offset
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(timestamp * fps))
        ok, frame = cap.read()
        if ok:
            results = model(frame, verbose=False)
            if results and len(results) > 0:
                result = results[0]
                frame_score = 0.0
                for box in result.boxes:
                    cls = int(box.cls[0])
                    conf = float(box.conf[0])
                    # Weight person detections (cls 0) higher
                    if cls == 0:
                        frame_score += conf * 3.0
                    else:
                        frame_score += conf
                scores.append(frame_score)
                
    cap.release()
    return float(sum(scores) / len(scores)) if scores else 0.0


def main():
    if len(sys.argv) < 4:
        raise SystemExit("Usage: broll_extract.py <videoPath> <outputDir> <count> [minDuration=2.0] [maxDuration=8.0]")
        
    video_path = sys.argv[1]
    output_dir = sys.argv[2]
    count = int(sys.argv[3])
    min_duration = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
    max_duration = float(sys.argv[5]) if len(sys.argv) > 5 else 8.0
    
    # ── Validate inputs ──────────────────────────────────────────────────────
    if not os.path.exists(video_path):
        print(json.dumps({"error": f"Video file not found: {video_path}"}))
        sys.exit(1)
        
    os.makedirs(output_dir, exist_ok=True)
    
    # ── 1. Run PySceneDetect ──────────────────────────────────────────────────
    try:
        scene_list = detect(video_path, ContentDetector(threshold=27))
    except Exception as e:
        print(json.dumps({"error": f"Scene detection failed: {str(e)}"}))
        sys.exit(1)
        
    scenes = []
    for scene in scene_list:
        start_sec = scene[0].get_seconds()
        end_sec = scene[1].get_seconds()
        duration = end_sec - start_sec
        
        # Skip if below min duration
        if duration < min_duration:
            continue
            
        # Limit to max duration
        actual_duration = min(duration, max_duration)
        scenes.append({
            "start": start_sec,
            "end": start_sec + actual_duration,
            "duration": actual_duration
        })
        
    if not scenes:
        print(json.dumps({"clips": []}))
        return
        
    # ── 2. Score scenes with YOLOv8 ──────────────────────────────────────────
    try:
        model = YOLO("yolov8n.pt")
    except Exception as e:
        print(json.dumps({"error": f"Failed to load YOLO model: {str(e)}"}))
        sys.exit(1)
        
    scored_scenes = []
    for s in scenes:
        score = score_scene(video_path, s["start"], s["duration"], model)
        # Add a tiny default score so it's still sortable
        score = max(score, 0.01)
        scored_scenes.append({
            "start": s["start"],
            "end": s["end"],
            "duration": s["duration"],
            "score": score
        })
        
    # Sort scenes by score descending
    scored_scenes.sort(key=lambda x: x["score"], reverse=True)
    top_scenes = scored_scenes[:count]
    
    # ── 3. Extract top scenes ────────────────────────────────────────────────
    extracted_clips = []
    for idx, s in enumerate(top_scenes):
        unique_id = uuid.uuid4().hex[:8]
        filename = f"broll_scene_{idx}_{unique_id}.mp4"
        output_path = os.path.join(output_dir, filename)
        
        try:
            extract_clip(video_path, s["start"], s["duration"], output_path)
            if os.path.exists(output_path) and os.path.getsize(output_path) > 0:
                extracted_clips.append({
                    "filePath": output_path,
                    "start": round(s["start"], 2),
                    "end": round(s["end"], 2),
                    "score": round(s["score"], 4)
                })
        except Exception as e:
            # Continue gracefully
            continue
            
    print(json.dumps({"clips": extracted_clips}))


if __name__ == "__main__":
    main()
