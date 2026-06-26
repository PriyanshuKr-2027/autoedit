import sys
import json
import os
import torch
from transformers import AutoProcessor, AutoModelForCausalLM
from PIL import Image
import cv2

MODEL_ID = "microsoft/Florence-2-base"

def extract_tags(caption, stopwords):
    clean = caption.lower()
    # Keep only alphanumeric characters and space
    clean = "".join([c if c.isalnum() or c.isspace() else " " for c in clean])
    words = clean.split()
    tags = [w for w in words if w not in stopwords and len(w) > 2]
    return list(set(tags))

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: florence_tag.py assetPath"}))
        sys.exit(1)
        
    asset_path = sys.argv[1]
    
    if not os.path.exists(asset_path):
        print(json.dumps({"error": f"File not found: {asset_path}"}))
        sys.exit(1)
        
    # Check if video or image
    is_video = asset_path.lower().endswith(('.mp4', '.mov', '.avi', '.mkv', '.webm'))
    
    if is_video:
        cap = cv2.VideoCapture(asset_path)
        if not cap.isOpened():
            print(json.dumps({"tags": []}))
            return
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        middle_frame = total_frames // 2
        cap.set(cv2.CAP_PROP_POS_FRAMES, middle_frame)
        ok, frame = cap.read()
        cap.release()
        if not ok:
            print(json.dumps({"tags": []}))
            return
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(rgb)
    else:
        try:
            image = Image.open(asset_path)
        except Exception as e:
            print(json.dumps({"tags": []}))
            return
        
    device = "cuda" if torch.cuda.is_available() else "cpu"
    
    try:
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID, 
            trust_remote_code=True, 
            torch_dtype=torch.float16 if device=="cuda" else torch.float32
        ).to(device)
        processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)
        
        task = "DETAILED_CAPTION"
        prompt = f"<{task}>"
        inputs = processor(text=prompt, images=image, return_tensors="pt").to(device)
        
        if device == "cuda":
            inputs = {k: v.to(torch.float16) if v.dtype == torch.float32 else v for k, v in inputs.items()}
            
        generated_ids = model.generate(**inputs, max_new_tokens=256, num_beams=3)
        generated_text = processor.batch_decode(generated_ids, skip_special_tokens=False)[0]
        parsed = processor.post_process_generation(generated_text, task=f"<{task}>", image_size=image.size)
        
        caption = parsed.get(f"<{task}>", "")
        if not caption and parsed:
            caption = list(parsed.values())[0]
    except Exception as e:
        # Gracefully handle download/loading/cuda errors
        print(json.dumps({"tags": [], "error": str(e)}))
        return
        
    # Stopwords list to filter tags
    stopwords = {
        'i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves', 'you', 'your', 'yours',
        'yourself', 'yourselves', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers',
        'herself', 'it', 'its', 'itself', 'they', 'them', 'their', 'theirs', 'themselves',
        'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'is', 'are',
        'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does',
        'did', 'doing', 'a', 'an', 'the', 'and', 'but', 'if', 'or', 'because', 'as', 'until',
        'while', 'of', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
        'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down',
        'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'then', 'once', 'here',
        'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more',
        'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
        'than', 'too', 'very', 's', 't', 'can', 'will', 'just', 'don', 'should', 'now'
    }
    
    tags = extract_tags(caption, stopwords)
    print(json.dumps({"tags": tags, "caption": caption}))

if __name__ == "__main__":
    main()
