"""
broll_match.py — Match transcript topics to b-roll footage using CLIP
Usage: python broll_match.py <transcriptJsonPath> <brollLibraryDir> [topK=3]
Output JSON to stdout: { "suggestions": [...] }
"""

import os
import sys
import json
import torch
import cv2
import clip
from PIL import Image
import numpy as np

# Reconfigure stdout to use UTF-8
sys.stdout.reconfigure(encoding='utf-8')


def get_video_frames(video_path):
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return []
    
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    frames = []
    
    if total_frames > 5:
        # Sample at 25%, 50%, 75% of duration
        indices = [int(total_frames * 0.25), int(total_frames * 0.5), int(total_frames * 0.75)]
        for idx in indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, frame = cap.read()
            if ok:
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                frames.append(Image.fromarray(rgb))
    else:
        # Fallback: read sequentially and take up to 3 frames
        count = 0
        while len(frames) < 3:
            ok, frame = cap.read()
            if not ok:
                break
            if count % 2 == 0:
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                frames.append(Image.fromarray(rgb))
            count += 1
            
    cap.release()
    return frames


def group_words_into_sentences(words):
    sentences = []
    current_words = []
    
    for w in words:
        current_words.append(w)
        text = w.get("word", "").strip()
        ends_with_punc = text.endswith((".", "!", "?"))
        is_break = w.get("sentenceBreak", False) or ends_with_punc or len(current_words) >= 10
        
        if is_break and current_words:
            start = current_words[0]["start"]
            end = current_words[-1]["end"]
            sentence_text = " ".join(item.get("word", "").strip() for item in current_words)
            sentences.append({
                "start": start,
                "end": end,
                "text": sentence_text
            })
            current_words = []
            
    if current_words:
        start = current_words[0]["start"]
        end = current_words[-1]["end"]
        sentence_text = " ".join(item.get("word", "").strip() for item in current_words)
        sentences.append({
            "start": start,
            "end": end,
            "text": sentence_text
        })
        
    return sentences


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Usage: broll_match.py <transcriptJsonPath> <brollLibraryDir> [topK=3]")
        
    transcript_path = sys.argv[1]
    broll_dir = sys.argv[2]
    top_k = int(sys.argv[3]) if len(sys.argv) > 3 else 3
    
    # ── Validate inputs ──────────────────────────────────────────────────────
    if not os.path.exists(transcript_path):
        print(json.dumps({"error": f"Transcript file not found: {transcript_path}"}))
        sys.exit(1)
        
    if not os.path.isdir(broll_dir):
        print(json.dumps({"error": f"B-Roll library directory not found: {broll_dir}"}))
        sys.exit(1)
        
    # Load transcript words
    try:
        with open(transcript_path, 'r', encoding='utf-8') as f:
            words = json.load(f)
            # Handle if the input is wrapped in {"words": [...]}
            if isinstance(words, dict) and "words" in words:
                words = words["words"]
    except Exception as e:
        print(json.dumps({"error": f"Failed to load transcript words: {str(e)}"}))
        sys.exit(1)
        
    if not words:
        print(json.dumps({"suggestions": []}))
        return
        
    sentences = group_words_into_sentences(words)
    
    # Locate all B-Roll video files
    video_extensions = ('.mp4', '.mov', '.avi', '.mkv', '.webm')
    broll_files = []
    for root, _, files in os.walk(broll_dir):
        for f in files:
            if f.lower().endswith(video_extensions):
                broll_files.append(os.path.join(root, f))
                
    if not broll_files:
        # Return suggestions with empty matches if no library files found
        suggestions = [
            {
                "sentenceStart": float(s["start"]),
                "sentenceEnd": float(s["end"]),
                "sentenceText": s["text"],
                "brollMatches": []
            }
            for s in sentences
        ]
        print(json.dumps({"suggestions": suggestions}))
        return
        
    # Load CLIP Model
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model, preprocess = clip.load("ViT-B/32", device=device)
    
    # ── Pre-encode B-Roll Library ────────────────────────────────────────────
    broll_embeddings = []
    for video_path in broll_files:
        try:
            frames = get_video_frames(video_path)
            if not frames:
                continue
                
            with torch.no_grad():
                stacked = torch.stack([preprocess(img) for img in frames]).to(device)
                features = model.encode_image(stacked)
                features = features / features.norm(dim=-1, keepdim=True)
                
            broll_embeddings.append({
                "filePath": video_path,
                "label": os.path.basename(video_path),
                "features": features
            })
        except Exception as e:
            # Silently skip failed videos to be robust
            continue
            
    # ── Match Sentences ──────────────────────────────────────────────────────
    suggestions = []
    
    for s in sentences:
        text_query = s["text"]
        matches = []
        
        try:
            with torch.no_grad():
                # Truncate text query to fit CLIP context limit (77 tokens)
                text_token = clip.tokenize([text_query], truncate=True).to(device)
                text_feature = model.encode_text(text_token)
                text_feature = text_feature / text_feature.norm(dim=-1, keepdim=True)
                
            for broll in broll_embeddings:
                similarities = (text_feature @ broll["features"].T).cpu().numpy()[0]
                max_score = float(np.max(similarities)) if len(similarities) > 0 else 0.0
                matches.append({
                    "filePath": broll["filePath"],
                    "score": round(max_score, 4),
                    "label": broll["label"]
                })
                
            # Sort matches by score descending
            matches.sort(key=lambda x: x["score"], reverse=True)
            top_matches = matches[:top_k]
            
            suggestions.append({
                "sentenceStart": float(s["start"]),
                "sentenceEnd": float(s["end"]),
                "sentenceText": text_query,
                "brollMatches": top_matches
            })
        except Exception as e:
            suggestions.append({
                "sentenceStart": float(s["start"]),
                "sentenceEnd": float(s["end"]),
                "sentenceText": text_query,
                "brollMatches": []
            })
            
    print(json.dumps({"suggestions": suggestions}))


if __name__ == "__main__":
    main()
