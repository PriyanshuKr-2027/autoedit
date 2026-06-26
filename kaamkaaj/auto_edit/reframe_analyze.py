import sys
import json
import cv2
import os
import uuid

def main():
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: python reframe_analyze.py video_path mode temp_dir"}))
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

    # Load face cascade
    cascade_path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
    face_cascade = cv2.CascadeClassifier(cascade_path)

    # 9:16 target size
    crop_h = height
    crop_w = int(height * 9 / 16)
    if crop_w % 2 != 0:
        crop_w += 1 # ensure even width

    detected_faces = []
    frames_to_check = []

    if mode == 'static':
        # Check single frame in the middle
        frames_to_check.append(total_frames // 2)
    else:
        # Dynamic: sample up to 10 frames across the video
        step = max(1, total_frames // 10)
        frames_to_check = [i for i in range(step, total_frames, step)][:10]

    best_face = None # (x, y, w, h)
    selected_frame = None

    for frame_idx in frames_to_check:
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
        ret, frame = cap.read()
        if not ret:
            continue
        
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = face_cascade.detectMultiScale(gray, 1.1, 4)
        
        if len(faces) > 0:
            # Take the largest face in this frame
            face = max(faces, key=lambda f: f[2] * f[3])
            detected_faces.append(face)
            if best_face is None or (face[2] * face[3]) > (best_face[2] * best_face[3]):
                best_face = face
                selected_frame = frame.copy()

    # Fallback to middle frame if no face detected
    if selected_frame is None:
        cap.set(cv2.CAP_PROP_POS_FRAMES, total_frames // 2)
        ret, selected_frame = cap.read()
        if not ret:
            import numpy as np
            selected_frame = np.zeros((height, width, 3), dtype=np.uint8)

    cap.release()

    face_detected = best_face is not None
    if face_detected:
        if mode == 'dynamic' and len(detected_faces) > 0:
            avg_center_x = sum(f[0] + f[2]/2 for f in detected_faces) / len(detected_faces)
            face_x = int(avg_center_x - best_face[2]/2)
            face_y = best_face[1]
            face_w = best_face[2]
            face_h = best_face[3]
        else:
            face_x, face_y, face_w, face_h = [int(v) for v in best_face]
        
        face_center_x = face_x + face_w // 2
        crop_x = face_center_x - crop_w // 2
    else:
        face_x, face_y, face_w, face_h = 0, 0, 0, 0
        crop_x = (width - crop_w) // 2

    # Clamp crop_x
    crop_x = max(0, min(crop_x, width - crop_w))
    crop_y = 0

    # Save preview images
    orig_preview_name = f"reframe_orig_{uuid.uuid4().hex}.jpg"
    ref_preview_name = f"reframe_ref_{uuid.uuid4().hex}.jpg"
    
    orig_path = os.path.join(temp_dir, orig_preview_name)
    ref_path = os.path.join(temp_dir, ref_preview_name)

    # Frame with face box overlay and crop box overlay
    overlay_frame = selected_frame.copy()
    if face_detected:
        cv2.rectangle(overlay_frame, (face_x, face_y), (face_x + face_w, face_y + face_h), (0, 255, 0), 3)
    cv2.rectangle(overlay_frame, (crop_x, crop_y), (crop_x + crop_w, crop_y + crop_h), (0, 255, 255), 2)
    cv2.imwrite(orig_path, overlay_frame)

    # Cropped reframed frame
    cropped_frame = selected_frame[crop_y:crop_y+crop_h, crop_x:crop_x+crop_w]
    cv2.imwrite(ref_path, cropped_frame)

    # Return result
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
