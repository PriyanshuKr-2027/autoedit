import sys
import json
import cv2
import os
import subprocess
import numpy as np

def track_face_mediapipe(video_path, sample_every_n_frames=10):
    try:
        import mediapipe as mp
    except ImportError:
        return []
        
    mp_face = mp.solutions.face_mesh
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return []
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    frames_data = []  # [{"time": t, "faces": [(x,y), ...]}]
    all_coords = []

    with mp_face.FaceMesh(max_num_faces=2, refine_landmarks=True, min_detection_confidence=0.5) as face_mesh:
        frame_idx = 0
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            if frame_idx % sample_every_n_frames == 0:
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = face_mesh.process(rgb_frame)
                faces = []
                if results.multi_face_landmarks:
                    h, w = frame.shape[:2]
                    for landmarks in results.multi_face_landmarks:
                        # nose tip (landmark 1)
                        nose = landmarks.landmark[1]
                        x = nose.x * w
                        y = nose.y * h
                        faces.append((x, y))
                        all_coords.append((x, y))
                frames_data.append({
                    "time": frame_idx / fps,
                    "faces": faces
                })
            frame_idx += 1
    cap.release()
    return frames_data, all_coords

def kmeans_2(points, max_iters=20):
    if len(points) < 2:
        return np.array([[0, 0], [0, 0]], dtype=np.float32)
    c0 = points[0]
    dists = np.sum((points - c0) ** 2, axis=1)
    c1 = points[np.argmax(dists)]
    centroids = np.array([c0, c1], dtype=np.float32)
    
    for _ in range(max_iters):
        d0 = np.sum((points - centroids[0]) ** 2, axis=1)
        d1 = np.sum((points - centroids[1]) ** 2, axis=1)
        labels = np.where(d0 < d1, 0, 1)
        
        new_c0 = points[labels == 0]
        new_c1 = points[labels == 1]
        
        if len(new_c0) > 0:
            centroids[0] = np.mean(new_c0, axis=0)
        if len(new_c1) > 0:
            centroids[1] = np.mean(new_c1, axis=0)
            
    return centroids

def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: python multi_speaker_frame.py videoPath audioPath outputDir"}))
        sys.exit(1)

    video_path = sys.argv[1]
    audio_path = sys.argv[2]
    output_dir = sys.argv[3]

    # Get video duration & dims
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        print(json.dumps({"error": "Cannot open video file"}))
        sys.exit(1)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total_duration = total_frames / fps
    cap.release()

    # 1. Run diarization via subprocess
    speaker_segments = []
    python_bin = sys.executable
    script_dir = os.path.dirname(os.path.abspath(__file__))
    diarize_script = os.path.join(script_dir, "diarize.py")
    
    try:
        env = os.environ.copy()
        res = subprocess.run([python_bin, diarize_script, audio_path], capture_output=True, text=True, env=env)
        if res.returncode == 0:
            diarize_data = json.loads(res.stdout)
            speaker_segments = diarize_data.get("segments", [])
    except Exception as e:
        # Silently fail and fallback to empty speaker segments
        pass

    # If no speaker turns detected, create dummy segment
    if not speaker_segments:
        speaker_segments = [{"start": 0, "end": total_duration, "speaker": "SPEAKER_00"}]

    # 2. Track faces with MediaPipe FaceMesh
    frames_data, all_coords = track_face_mediapipe(video_path)

    # Cluster detected face coordinates into 2 positions
    if len(all_coords) < 10:
        centroids = np.array([[width * 0.3, height / 2], [width * 0.7, height / 2]], dtype=np.float32)
    else:
        centroids = kmeans_2(np.array(all_coords))
        # If centroids are too close (e.g. same speaker tracked twice), default them left/right
        if np.linalg.norm(centroids[0] - centroids[1]) < 80:
            centroids = np.array([[width * 0.3, height / 2], [width * 0.7, height / 2]], dtype=np.float32)

    # 3. Correlate speakers to centroids (voting)
    votes = {}
    for seg in speaker_segments:
        spk = seg["speaker"]
        if spk not in votes:
            votes[spk] = {0: 0, 1: 0}

    def get_active_speaker(t):
        active = []
        for seg in speaker_segments:
            if seg["start"] <= t <= seg["end"]:
                active.append(seg["speaker"])
        return list(set(active))

    for frame_info in frames_data:
        t = frame_info["time"]
        speakers = get_active_speaker(t)
        if len(speakers) == 1:
            speaker = speakers[0]
            for face in frame_info["faces"]:
                d0 = np.sum((np.array(face) - centroids[0]) ** 2)
                d1 = np.sum((np.array(face) - centroids[1]) ** 2)
                cluster_idx = 0 if d0 < d1 else 1
                if speaker in votes:
                    votes[speaker][cluster_idx] += 1

    speaker_centers = {}
    speakers_list = sorted(list(votes.keys()))
    if len(speakers_list) >= 2:
        spk0 = speakers_list[0]
        spk1 = speakers_list[1]
        v00 = votes[spk0][0]
        v01 = votes[spk0][1]
        v10 = votes[spk1][0]
        v11 = votes[spk1][1]
        if v00 + v11 > v01 + v10:
            speaker_centers[spk0] = centroids[0]
            speaker_centers[spk1] = centroids[1]
        else:
            speaker_centers[spk0] = centroids[1]
            speaker_centers[spk1] = centroids[0]
    elif len(speakers_list) == 1:
        spk = speakers_list[0]
        v0 = votes[spk][0]
        v1 = votes[spk][1]
        speaker_centers[spk] = centroids[0] if v0 > v1 else centroids[1]
        other_spk = "SPEAKER_01" if spk == "SPEAKER_00" else "SPEAKER_00"
        speaker_centers[other_spk] = centroids[1] if v0 > v1 else centroids[0]
    else:
        speaker_centers["SPEAKER_00"] = centroids[0]
        speaker_centers["SPEAKER_01"] = centroids[1]

    # Ensure speaker_centers has both speakers
    if "SPEAKER_00" not in speaker_centers:
        speaker_centers["SPEAKER_00"] = centroids[0]
    if "SPEAKER_01" not in speaker_centers:
        speaker_centers["SPEAKER_01"] = centroids[1]

    # 4. Generate crop segments plan
    event_times = [0.0, total_duration]
    for seg in speaker_segments:
        event_times.append(seg["start"])
        event_times.append(seg["end"])
    event_times = sorted(list(set(event_times)))

    raw_segments = []
    last_speaker = "SPEAKER_00"

    for i in range(len(event_times) - 1):
        start = event_times[i]
        end = event_times[i+1]
        duration = end - start
        if duration < 0.1:
            continue
        
        active = get_active_speaker((start + end) / 2)
        if len(active) == 0:
            raw_segments.append({
                "start": start,
                "end": end,
                "speaker": last_speaker
            })
        elif len(active) == 1:
            last_speaker = active[0]
            raw_segments.append({
                "start": start,
                "end": end,
                "speaker": active[0]
            })
        else:
            raw_segments.append({
                "start": start,
                "end": end,
                "mode": "split"
            })

    # Merge adjacent similar segments
    merged_segments = []
    for seg in raw_segments:
        if not merged_segments:
            merged_segments.append(seg)
        else:
            last = merged_segments[-1]
            if last.get("speaker") == seg.get("speaker") and last.get("mode") == seg.get("mode"):
                last["end"] = seg["end"]
            else:
                merged_segments.append(seg)

    # 5. Populate crop dimensions
    crop_h = (height // 2) * 2
    crop_w = int(crop_h * 9 / 16)
    if crop_w % 2 != 0:
        crop_w += 1

    crop_h_split = crop_h // 2

    final_segments = []
    for seg in merged_segments:
        start = round(seg["start"], 3)
        end = round(seg["end"], 3)
        
        if seg.get("mode") == "split":
            # Crop Speaker 0 & 1
            cx_A, cy_A = speaker_centers["SPEAKER_00"]
            cx_B, cy_B = speaker_centers["SPEAKER_01"]
            
            x_A = int(max(0, min(cx_A - crop_w / 2, width - crop_w)))
            y_A = int(max(0, min(cy_A - crop_h_split / 2, height - crop_h_split)))
            
            x_B = int(max(0, min(cx_B - crop_w / 2, width - crop_w)))
            y_B = int(max(0, min(cy_B - crop_h_split / 2, height - crop_h_split)))
            
            final_segments.append({
                "start": start,
                "end": end,
                "mode": "split",
                "filters": [
                    f"crop={crop_w}:{crop_h_split}:{x_A}:{y_A}",
                    f"crop={crop_w}:{crop_h_split}:{x_B}:{y_B}"
                ]
            })
        else:
            spk = seg["speaker"]
            cx, cy = speaker_centers.get(spk, centroids[0])
            x = int(max(0, min(cx - crop_w / 2, width - crop_w)))
            y = 0
            
            final_segments.append({
                "start": start,
                "end": end,
                "speaker": spk,
                "cropFilter": f"crop={crop_w}:{crop_h}:{x}:{y}"
            })

    output_payload = {
        "segments": final_segments,
        "speaker_centers": {
            "SPEAKER_00": [float(speaker_centers["SPEAKER_00"][0]), float(speaker_centers["SPEAKER_00"][1])],
            "SPEAKER_01": [float(speaker_centers["SPEAKER_01"][0]), float(speaker_centers["SPEAKER_01"][1])]
        }
    }
    
    print(json.dumps(output_payload))

if __name__ == '__main__':
    main()
