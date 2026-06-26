import sys
import json
import cv2
import os
import uuid
import numpy as np

def track_face_mediapipe(video_path, sample_every_n_frames=5):
    try:
        import mediapipe as mp
    except ImportError:
        # Fallback if mediapipe is not installed yet
        return []
        
    mp_face = mp.solutions.face_mesh
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return []
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    positions = []  # [{time, x, y}]

    with mp_face.FaceMesh(max_num_faces=2, refine_landmarks=True, min_detection_confidence=0.5) as face_mesh:
        frame_idx = 0
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            if frame_idx % sample_every_n_frames == 0:
                # Convert BGR to RGB
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = face_mesh.process(rgb_frame)
                if results.multi_face_landmarks:
                    # Use nose tip (landmark 1) as the tracking anchor — stable across expressions
                    nose = results.multi_face_landmarks[0].landmark[1]
                    h, w = frame.shape[:2]
                    positions.append({
                        "time": frame_idx / fps,
                        "x": nose.x * w,
                        "y": nose.y * h,
                    })
            frame_idx += 1
    cap.release()
    return positions

def smooth_positions(positions, window=5):
    if len(positions) == 0:
        return []
    if len(positions) < window:
        window = len(positions)
    if window < 1:
        return positions
    xs = np.array([p["x"] for p in positions])
    ys = np.array([p["y"] for p in positions])
    kernel = np.ones(window) / window
    smoothed_x = np.convolve(xs, kernel, mode='same')
    smoothed_y = np.convolve(ys, kernel, mode='same')
    return [{"time": p["time"], "x": float(sx), "y": float(sy)} for p, sx, sy in zip(positions, smoothed_x, smoothed_y)]

def make_ffmpeg_expression(keyframes, coord_key, crop_size, max_val):
    expr = ""
    for k in reversed(keyframes):
        val = max(0, min(k[coord_key] - crop_size / 2, max_val))
        val_str = f"{val:.2f}"
        if not expr:
            expr = val_str
        else:
            expr = f"if(lt(t,{k['time']:.3f}),{val_str},{expr})"
    return expr

def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: python smart_reframe.py video_path mode temp_dir"}))
        sys.exit(1)

    video_path = sys.argv[1]
    mode = sys.argv[2] # 'static' or 'dynamic'
    temp_dir = sys.argv[3]

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        print(json.dumps({"error": "Cannot open video file"}))
        sys.exit(1)

    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()

    # 9:16 target size
    crop_h = height
    crop_w = int(height * 9 / 16)
    if crop_w % 2 != 0:
        crop_w += 1 # ensure even width

    if mode == 'dynamic':
        positions = track_face_mediapipe(video_path)
        smoothed = smooth_positions(positions)
        
        # If no face detected or mediaPipe failed, fallback to middle static crop
        if not smoothed:
            # Fallback to middle frame static crop
            crop_x = (width - crop_w) // 2
            crop_y = 0
            
            orig_preview_name = f"reframe_orig_{uuid.uuid4().hex}.jpg"
            ref_preview_name = f"reframe_ref_{uuid.uuid4().hex}.jpg"
            orig_path = os.path.join(temp_dir, orig_preview_name)
            ref_path = os.path.join(temp_dir, ref_preview_name)
            
            cap = cv2.VideoCapture(video_path)
            cap.set(cv2.CAP_PROP_POS_FRAMES, total_frames // 2)
            ret, selected_frame = cap.read()
            if not ret:
                selected_frame = np.zeros((height, width, 3), dtype=np.uint8)
            cap.release()
            
            cv2.imwrite(orig_path, selected_frame)
            cropped_frame = selected_frame[crop_y:crop_y+crop_h, crop_x:crop_x+crop_w]
            cv2.imwrite(ref_path, cropped_frame)
            
            result = {
                "face_detected": False,
                "keyframes": [],
                "ffmpegFilter": f"crop={crop_w}:{crop_h}:{crop_x}:{crop_y}",
                "crop_x": crop_x,
                "crop_y": crop_y,
                "crop_w": crop_w,
                "crop_h": crop_h,
                "original_preview_name": orig_preview_name,
                "reframed_preview_name": ref_preview_name
            }
            print(json.dumps(result))
            return

        # Downsample keyframes for FFmpeg expression to avoid exceeding parser limit
        max_expr_keyframes = 50
        if len(smoothed) > max_expr_keyframes:
            step = len(smoothed) // max_expr_keyframes
            expr_keyframes = smoothed[::step][:max_expr_keyframes]
        else:
            expr_keyframes = smoothed

        x_expr = make_ffmpeg_expression(expr_keyframes, "x", crop_w, width - crop_w)
        y_expr = make_ffmpeg_expression(expr_keyframes, "y", crop_h, height - crop_h)
        zoom_val = f"({width}/{crop_w})"
        ffmpeg_filter = f"zoompan=z='{zoom_val}':x='{x_expr}':y='{y_expr}':d=1:s={crop_w}x{crop_h}"

        # Save preview images using the first tracked frame
        first_frame_idx = int(smoothed[0]["time"] * fps)
        cap = cv2.VideoCapture(video_path)
        cap.set(cv2.CAP_PROP_POS_FRAMES, first_frame_idx)
        ret, selected_frame = cap.read()
        if not ret:
            selected_frame = np.zeros((height, width, 3), dtype=np.uint8)
        cap.release()

        orig_preview_name = f"reframe_orig_{uuid.uuid4().hex}.jpg"
        ref_preview_name = f"reframe_ref_{uuid.uuid4().hex}.jpg"
        orig_path = os.path.join(temp_dir, orig_preview_name)
        ref_path = os.path.join(temp_dir, ref_preview_name)

        # Draw box overlays on preview
        first_x = int(max(0, min(smoothed[0]["x"] - crop_w / 2, width - crop_w)))
        first_y = int(max(0, min(smoothed[0]["y"] - crop_h / 2, height - crop_h)))
        
        overlay_frame = selected_frame.copy()
        cv2.rectangle(overlay_frame, (first_x, first_y), (first_x + crop_w, first_y + crop_h), (0, 255, 255), 2)
        cv2.imwrite(orig_path, overlay_frame)

        cropped_frame = selected_frame[first_y:first_y+crop_h, first_x:first_x+crop_w]
        cv2.imwrite(ref_path, cropped_frame)

        result = {
            "face_detected": True,
            "keyframes": smoothed,
            "ffmpegFilter": ffmpeg_filter,
            "crop_x": first_x,
            "crop_y": first_y,
            "crop_w": crop_w,
            "crop_h": crop_h,
            "original_preview_name": orig_preview_name,
            "reframed_preview_name": ref_preview_name
        }
        print(json.dumps(result))

    else:
        # Static mode — CascadeClassifier remains unchanged
        cap = cv2.VideoCapture(video_path)
        cascade_path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        face_cascade = cv2.CascadeClassifier(cascade_path)

        detected_faces = []
        frames_to_check = [total_frames // 2]
        best_face = None
        selected_frame = None

        for frame_idx in frames_to_check:
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
            ret, frame = cap.read()
            if not ret:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            faces = face_cascade.detectMultiScale(gray, 1.1, 4)
            if len(faces) > 0:
                face = max(faces, key=lambda f: f[2] * f[3])
                detected_faces.append(face)
                if best_face is None or (face[2] * face[3]) > (best_face[2] * best_face[3]):
                    best_face = face
                    selected_frame = frame.copy()

        if selected_frame is None:
            cap.set(cv2.CAP_PROP_POS_FRAMES, total_frames // 2)
            ret, selected_frame = cap.read()
            if not ret:
                selected_frame = np.zeros((height, width, 3), dtype=np.uint8)

        cap.release()

        face_detected = best_face is not None
        if face_detected:
            face_x, face_y, face_w, face_h = [int(v) for v in best_face]
            face_center_x = face_x + face_w // 2
            crop_x = face_center_x - crop_w // 2
        else:
            face_x, face_y, face_w, face_h = 0, 0, 0, 0
            crop_x = (width - crop_w) // 2

        crop_x = max(0, min(crop_x, width - crop_w))
        crop_y = 0

        orig_preview_name = f"reframe_orig_{uuid.uuid4().hex}.jpg"
        ref_preview_name = f"reframe_ref_{uuid.uuid4().hex}.jpg"
        orig_path = os.path.join(temp_dir, orig_preview_name)
        ref_path = os.path.join(temp_dir, ref_preview_name)

        overlay_frame = selected_frame.copy()
        if face_detected:
            cv2.rectangle(overlay_frame, (face_x, face_y), (face_x + face_w, face_y + face_h), (0, 255, 0), 3)
        cv2.rectangle(overlay_frame, (crop_x, crop_y), (crop_x + crop_w, crop_y + crop_h), (0, 255, 255), 2)
        cv2.imwrite(orig_path, overlay_frame)

        cropped_frame = selected_frame[crop_y:crop_y+crop_h, crop_x:crop_x+crop_w]
        cv2.imwrite(ref_path, cropped_frame)

        result = {
            "face_detected": face_detected,
            "face_x": face_x,
            "face_y": face_y,
            "face_w": face_w,
            "face_h": face_h,
            "crop_x": crop_x,
            "crop_y": crop_y,
            "crop_w": crop_w,
            "crop_h": crop_h,
            "original_preview_name": orig_preview_name,
            "reframed_preview_name": ref_preview_name
        }
        print(json.dumps(result))

if __name__ == '__main__':
    main()
