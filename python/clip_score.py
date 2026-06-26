import sys
import json
import os
import torch
import cv2
import clip
from PIL import Image
import numpy as np

def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: clip_score.py videoPath keyword1 keyword2 ..."}))
        sys.exit(1)
    
    video_path = sys.argv[1]
    keywords = sys.argv[2:]
    query_text = " ".join(keywords)
    
    if not os.path.exists(video_path):
        print(json.dumps({"error": f"File not found: {video_path}"}))
        sys.exit(1)
        
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        print(json.dumps({"score": 0.0, "best_timestamp": 0.0}))
        return
        
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total_frames / fps if fps > 0 else 0
    
    if duration <= 0:
        cap.release()
        print(json.dumps({"score": 0.0, "best_timestamp": 0.0}))
        return

    # Sample up to 15 frames evenly spaced across the video duration
    num_samples = min(15, max(3, int(duration)))
    sample_indices = np.linspace(0, total_frames - 1, num_samples, dtype=int)
    
    frames = []
    timestamps = []
    for idx in sample_indices:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if ok:
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            frames.append(Image.fromarray(rgb))
            timestamps.append(float(idx) / fps)
            
    cap.release()
    
    if not frames:
        print(json.dumps({"score": 0.0, "best_timestamp": 0.0}))
        return
        
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model, preprocess = clip.load("ViT-B/32", device=device)
    
    with torch.no_grad():
        stacked = torch.stack([preprocess(img) for img in frames]).to(device)
        image_features = model.encode_image(stacked)
        image_features = image_features / image_features.norm(dim=-1, keepdim=True)
        
        text_token = clip.tokenize([query_text], truncate=True).to(device)
        text_feature = model.encode_text(text_token)
        text_feature = text_feature / text_feature.norm(dim=-1, keepdim=True)
        
        similarities = (text_feature @ image_features.T).cpu().numpy()[0]
        
    best_idx = int(np.argmax(similarities))
    best_score = float(similarities[best_idx])
    best_timestamp = float(timestamps[best_idx])
    
    print(json.dumps({"score": best_score, "best_timestamp": best_timestamp}))

if __name__ == "__main__":
    main()
