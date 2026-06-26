"""build_footage_index.py

Args:
    videoPath       - path to the source video
    outputJsonPath  - where to write the finished index JSON
    [--words path]  - optional path to an existing Whisper words JSON
                      (skips in-process transcription when provided)
    [--chunkSecs N] - target transcript chunk size in seconds (default: 10)

Output schema
─────────────
{
  "videoPath": "...",
  "builtAt": "ISO-timestamp",
  "chunks": [
    {
      "start":         float,   // scene start (seconds)
      "end":           float,   // scene end   (seconds)
      "transcript":    str,     // Whisper words that fall inside this scene
      "visualCaption": str,     // Florence-2 DETAILED_CAPTION of mid-frame
      "clipEmbedding": [float]  // 512-dim CLIP ViT-B/32 image embedding
    },
    ...
  ]
}

Notes
─────
• Scene detection (PySceneDetect) drives chunk boundaries.
  If no scenes are found the whole video is treated as one chunk.
• Florence-2 and CLIP models are each loaded exactly once.
• Keyframes are extracted in-process with OpenCV and never written to disk.
• All heavy imports are deferred inside main() so --help is instant.
"""

import json
import os
import sys
import tempfile
from datetime import datetime, timezone


# ── helpers ────────────────────────────────────────────────────────────────────

def parse_args():
    args = {
        "video_path":    None,
        "output_path":   None,
        "words_path":    None,
        "chunk_secs":    10.0,
    }
    positional = []
    i = 1
    while i < len(sys.argv):
        arg = sys.argv[i]
        if arg == "--words" and i + 1 < len(sys.argv):
            args["words_path"] = sys.argv[i + 1]; i += 2
        elif arg == "--chunkSecs" and i + 1 < len(sys.argv):
            args["chunk_secs"] = float(sys.argv[i + 1]); i += 2
        else:
            positional.append(arg); i += 1

    if len(positional) < 2:
        raise SystemExit(
            "Usage: build_footage_index.py <videoPath> <outputJsonPath> "
            "[--words <wordsJson>] [--chunkSecs <N>]"
        )
    args["video_path"]  = positional[0]
    args["output_path"] = positional[1]
    return args


def detect_scenes(video_path):
    """Return list of {start, end} dicts via PySceneDetect."""
    import os as _os
    script_dir = _os.path.dirname(_os.path.abspath(__file__))
    if script_dir in sys.path:
        sys.path.remove(script_dir)
    if "" in sys.path:
        sys.path.remove("")

    from scenedetect import ContentDetector, detect
    scene_list = detect(video_path, ContentDetector(threshold=27))
    return [
        {"start": round(s[0].get_seconds(), 3), "end": round(s[1].get_seconds(), 3)}
        for s in scene_list
    ]


def video_duration(video_path):
    import cv2
    cap = cv2.VideoCapture(video_path)
    fps   = cap.get(cv2.CAP_PROP_FPS) or 30
    total = cap.get(cv2.CAP_PROP_FRAME_COUNT)
    cap.release()
    return total / fps if fps else 0


def extract_frame_pil(video_path, timestamp, cap_cache={}):
    """Return a PIL Image of the frame nearest to `timestamp` (seconds).
    Re-uses a single cv2.VideoCapture across calls for speed.
    """
    import cv2
    from PIL import Image as PILImage
    import numpy as np

    if video_path not in cap_cache:
        cap_cache[video_path] = cv2.VideoCapture(video_path)
    cap = cap_cache[video_path]
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(timestamp * fps))
    ok, frame = cap.read()
    if not ok:
        return None
    return PILImage.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))


def release_cap_cache(video_path, cap_cache={}):
    if video_path in cap_cache:
        cap_cache[video_path].release()
        del cap_cache[video_path]


def words_in_window(words, start, end):
    """Collect word tokens whose start time falls within [start, end)."""
    tokens = []
    for w in words:
        t = w.get("start") or w.get("startTime") or 0
        if start <= t < end:
            tokens.append(w.get("word") or w.get("text") or "")
    return " ".join(t for t in tokens if t).strip()


def load_florence():
    """Load Florence-2 model + processor once, return (model, processor, device)."""
    import torch
    from transformers import AutoProcessor, AutoModelForCausalLM

    MODEL_ID = "microsoft/Florence-2-base"
    device   = "cuda" if torch.cuda.is_available() else "cpu"
    dtype    = torch.float16 if device == "cuda" else torch.float32
    print("[index] Loading Florence-2...", file=sys.stderr)
    model = AutoModelForCausalLM.from_pretrained(
        MODEL_ID, trust_remote_code=True, torch_dtype=dtype
    ).to(device)
    processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)
    return model, processor, device


def florence_caption(image, model, processor, device):
    """Run <DETAILED_CAPTION> on a PIL image, return caption string."""
    import torch

    task   = "<DETAILED_CAPTION>"
    inputs = processor(text=task, images=image, return_tensors="pt").to(device)
    with torch.no_grad():
        generated_ids = model.generate(**inputs, max_new_tokens=256, num_beams=3)
    generated_text = processor.batch_decode(generated_ids, skip_special_tokens=False)[0]
    parsed = processor.post_process_generation(
        generated_text, task=task, image_size=image.size
    )
    # parsed is a dict like {"<DETAILED_CAPTION>": "some text"}
    return parsed.get(task) or parsed.get(list(parsed.keys())[0]) or ""


def load_clip():
    """Load CLIP ViT-B/32 once, return (model, preprocess, device)."""
    import clip
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print("[index] Loading CLIP...", file=sys.stderr)
    import os
    models_dir = os.environ.get("CLIPAI_MODELS_DIR")
    model, preprocess = clip.load("ViT-B/32", device=device, download_root=models_dir)

    return model, preprocess, device


def clip_embedding(image, model, preprocess, device):
    """Return a 512-dim list[float] CLIP image embedding (L2-normalised)."""
    import torch

    image_input = preprocess(image).unsqueeze(0).to(device)
    with torch.no_grad():
        emb = model.encode_image(image_input)
        emb = emb / emb.norm(dim=-1, keepdim=True)
    return emb[0].cpu().tolist()


# ── main ───────────────────────────────────────────────────────────────────────

def main():
    args = parse_args()
    video_path  = args["video_path"]
    output_path = args["output_path"]

    if not os.path.isfile(video_path):
        raise SystemExit(f"Video not found: {video_path}")

    # ── 1. Load transcript words ───────────────────────────────────────────────
    words = []
    if args["words_path"] and os.path.isfile(args["words_path"]):
        print(f"[index] Loading words from {args['words_path']}", file=sys.stderr)
        with open(args["words_path"], "r", encoding="utf-8") as fh:
            words = json.load(fh)
    else:
        print("[index] No words file provided — transcript will be empty", file=sys.stderr)

    # ── 2. Detect scenes ──────────────────────────────────────────────────────
    print("[index] Detecting scenes...", file=sys.stderr)
    try:
        scenes = detect_scenes(video_path)
    except Exception as err:
        print(f"[index] Scene detection failed ({err}), using full video", file=sys.stderr)
        scenes = []

    if not scenes:
        duration = video_duration(video_path)
        scenes   = [{"start": 0.0, "end": round(duration, 3)}]

    print(f"[index] {len(scenes)} scene(s) found", file=sys.stderr)

    # ── 3. Load models once ───────────────────────────────────────────────────
    fl_model, fl_proc, fl_device = load_florence()
    cl_model, cl_prep, cl_device = load_clip()

    # ── 4. Build chunks ───────────────────────────────────────────────────────
    chunks = []
    for i, scene in enumerate(scenes):
        s_start = scene["start"]
        s_end   = scene["end"]
        mid     = s_start + (s_end - s_start) / 2.0

        print(
            f"[index] Scene {i+1}/{len(scenes)}: {s_start:.1f}s–{s_end:.1f}s",
            file=sys.stderr,
        )

        # Transcript text for this scene
        transcript = words_in_window(words, s_start, s_end)

        # Keyframe at scene midpoint
        frame = extract_frame_pil(video_path, mid)

        visual_caption = ""
        emb            = []

        if frame is not None:
            try:
                visual_caption = florence_caption(frame, fl_model, fl_proc, fl_device)
            except Exception as err:
                print(f"[index]   Florence failed: {err}", file=sys.stderr)

            try:
                emb = clip_embedding(frame, cl_model, cl_prep, cl_device)
            except Exception as err:
                print(f"[index]   CLIP failed: {err}", file=sys.stderr)
        else:
            print(f"[index]   Could not extract frame at {mid:.1f}s", file=sys.stderr)

        chunks.append({
            "start":         s_start,
            "end":           s_end,
            "transcript":    transcript,
            "visualCaption": visual_caption,
            "clipEmbedding": emb,
        })

    # Release the shared capture
    release_cap_cache(video_path)

    # ── 5. Write output ───────────────────────────────────────────────────────
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

    index = {
        "videoPath": video_path,
        "builtAt":   datetime.now(timezone.utc).isoformat(),
        "chunks":    chunks,
    }

    with open(output_path, "w", encoding="utf-8") as fh:
        json.dump(index, fh)

    # Emit a compact summary to stdout for the Node.js bridge
    print(json.dumps({
        "outputPath": output_path,
        "chunkCount": len(chunks),
        "sceneCount": len(scenes),
    }))


if __name__ == "__main__":
    main()
