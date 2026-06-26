import sys
import json
import cv2
from deepface import DeepFace

def main():
    video_path = sys.argv[1]
    sample_rate = 1.0
    for i, arg in enumerate(sys.argv):
        if arg == "--sampleRate":
            sample_rate = float(sys.argv[i+1])

    cap = cv2.VideoCapture(video_path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    sample_every_n = max(1, int(fps / sample_rate))

    results = []
    frame_idx = 0
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
        if frame_idx % sample_every_n == 0:
            try:
                analysis = DeepFace.analyze(frame, actions=['emotion'], enforce_detection=False, silent=True)
                if isinstance(analysis, list):
                    analysis = analysis[0]
                emotions = analysis['emotion']
                dominant = analysis['dominant_emotion']
                results.append({
                    "time": frame_idx / fps,
                    "dominant": dominant,
                    "intensity": emotions[dominant] / 100.0,
                    "scores": {k: round(v/100.0, 3) for k, v in emotions.items()}
                })
            except Exception:
                pass  # no face detected in this frame — skip
        frame_idx += 1
    cap.release()

    print(json.dumps({"frames": results}))

if __name__ == "__main__":
    main()
