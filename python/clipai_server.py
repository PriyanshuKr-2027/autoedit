from flask import Flask, request, jsonify
import sys
import os
import traceback
import subprocess
import json

import time
import threading

app = Flask(__name__)

# ── Lazy-loaded module cache ──────────────────────────────────────────────
# Models are loaded ONCE on first use, then kept in memory
_cache = {}
_cache_access_times = {}
_cache_lock = threading.Lock()

def get_cached(key, loader):
    with _cache_lock:
        if key not in _cache:
            # Check system memory before loading new model
            try:
                import psutil
                import gc
                available_gb = psutil.virtual_memory().available / (1024**3)
                print(f"[Memory] Available memory before loading {key}: {available_gb:.2f} GB", flush=True)
                if available_gb < 1.5 and _cache:
                    # Evict least recently used model
                    lru_key = min(_cache_access_times, key=_cache_access_times.get)
                    print(f"[Memory] Low memory: Evicting {lru_key}...", flush=True)
                    del _cache[lru_key]
                    del _cache_access_times[lru_key]
                    gc.collect()
                    if 'torch' in sys.modules:
                        import torch
                        if torch.cuda.is_available():
                            torch.cuda.empty_cache()
            except ImportError:
                print("[Memory] psutil not installed, skipping memory-based model eviction", flush=True)
            except Exception as mem_err:
                print(f"[Memory] Error during eviction check: {mem_err}", flush=True)

            print(f"[clipai_server] Loading {key}...", flush=True)
            _cache[key] = loader()
            print(f"[clipai_server] {key} ready", flush=True)
            
        _cache_access_times[key] = time.time()
        return _cache[key]

# ── Route: health check ───────────────────────────────────────────────────
@app.route('/health')
def health():
    return jsonify({ "status": "ok", "loaded": list(_cache.keys()) })

# ── Route: whisper transcription ──────────────────────────────────────────
@app.route('/transcribe', methods=['POST'])
def transcribe():
    try:
        data = request.json
        audio_path = data['audioPath']
        language = data.get('language', 'auto')
        
        def load_whisper():
            from faster_whisper import WhisperModel
            model_size = os.environ.get('WHISPER_MODEL', 'small')
            # Use CUDA if available, default to cpu
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
            compute_type = "float16" if device == "cuda" else "int8"
            return WhisperModel(model_size, device=device, compute_type=compute_type)
        
        model = get_cached('whisper', load_whisper)
        segments, info = model.transcribe(
            audio_path,
            language=None if language == 'auto' else language,
            word_timestamps=True,
            vad_filter=True,
        )
        
        words = []
        seg_list = []
        for seg in segments:
            seg_list.append({ "text": seg.text, "start": seg.start, "end": seg.end })
            if seg.words:
                for w in seg.words:
                    words.append({ "word": w.word.strip(), "start": w.start, "end": w.end, "confidence": w.probability })
        
        return jsonify({ "words": words, "segments": seg_list, "language": info.language })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: whisper cpp transcription ──────────────────────────────────────
@app.route('/transcribe-cpp', methods=['POST'])
def transcribe_cpp():
    try:
        data = request.json
        audio_path = data['audioPath']
        model_path = data['modelPath']
        
        def load_whisper_cpp():
            from pywhispercpp.model import Model
            return Model(model_path)
            
        # Cache model instance by model path to support swapping
        cache_key = f"whisper_cpp_{model_path}"
        model = get_cached(cache_key, load_whisper_cpp)
        
        segments = model.transcribe(audio_path)
        words = []
        segment_list = []
        
        for segment in segments:
            segment_list.append({
                "text": segment.text.strip(),
                "start": segment.t0 / 100.0,
                "end": segment.t1 / 100.0
            })
            if hasattr(segment, 'tokens'):
                for token in segment.tokens:
                    text = token.text.strip()
                    if text and not text.startswith("["):
                        words.append({
                            "word": text,
                            "start": token.t0 / 100.0 if hasattr(token, 't0') else segment.t0 / 100.0,
                            "end": token.t1 / 100.0 if hasattr(token, 't1') else segment.t1 / 100.0
                        })
                        
        return jsonify({
            "words": words,
            "segments": segment_list,
            "language": "en"
        })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: YOLO face detection ────────────────────────────────────────────
@app.route('/yolo-detect', methods=['POST'])
def yolo_detect():
    try:
        data = request.json
        video_path = data['videoPath']
        sample_rate = data.get('sampleRate', 30)
        
        def load_yolo():
            from ultralytics import YOLO
            return YOLO('yolov8n.pt')
        
        model = get_cached('yolo', load_yolo)
        
        import cv2
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return jsonify([])
            
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        detections = []
        frame_num = 0
        
        while True:
            ret, frame = cap.read()
            if not ret: break
            if frame_num % sample_rate == 0:
                results = model(frame, verbose=False)
                objects = []
                for r in results:
                    for box in r.boxes:
                        objects.append({
                            "class": r.names[int(box.cls)],
                            "confidence": float(box.conf),
                            "bbox": box.xyxyn[0].tolist()
                        })
                if objects:
                    detections.append({ "frame": frame_num, "time": frame_num / fps, "objects": objects })
            frame_num += 1
        
        cap.release()
        return jsonify(detections)
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: librosa beats ──────────────────────────────────────────────────
@app.route('/detect-beats', methods=['POST'])
def detect_beats():
    try:
        import librosa
        data = request.json
        audio_path = data['audioPath']
        y, sr = librosa.load(audio_path, mono=True)
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
        
        # tempo can be an array in newer librosa versions, handle it gracefully
        if hasattr(tempo, 'tolist'):
            bpm_val = float(tempo.tolist()[0]) if tempo.size > 0 else 0.0
        else:
            bpm_val = float(tempo)
            
        return jsonify({ "bpm": bpm_val, "beats": beat_times })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: silence detection ──────────────────────────────────────────────
@app.route('/detect-silence', methods=['POST'])
def detect_silence():
    try:
        import librosa
        data = request.json
        audio_path = data['audioPath']
        threshold_db = data.get('thresholdDb', -40)
        min_duration = data.get('minDuration', 0.5)
        
        y, sr = librosa.load(audio_path, mono=True)
        rms = librosa.feature.rms(y=y)[0]
        times = librosa.times_like(rms, sr=sr)
        threshold_linear = librosa.db_to_amplitude(threshold_db)
        
        silences = []
        in_silence = False
        silence_start = 0
        
        for i, (t, r) in enumerate(zip(times, rms)):
            if r < threshold_linear and not in_silence:
                in_silence = True
                silence_start = float(t)
            elif r >= threshold_linear and in_silence:
                duration = float(t) - silence_start
                if duration >= min_duration:
                    silences.append({ "start": silence_start, "end": float(t) })
                in_silence = False
        
        return jsonify({ "silenceRanges": silences, "totalSilence": sum(s['end']-s['start'] for s in silences) })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: DeepFilter denoise ─────────────────────────────────────────────
@app.route('/denoise', methods=['POST'])
def denoise():
    try:
        data = request.json
        audio_path = data['audioPath']
        output_path = data['outputPath']
        
        def load_deepfilter():
            from df.enhance import init_df, enhance
            model, df_state, _ = init_df()
            return (model, df_state, enhance)
        
        model, df_state, enhance_fn = get_cached('deepfilter', load_deepfilter)
        
        import torchaudio
        audio, sr = torchaudio.load(audio_path)
        enhanced = enhance_fn(model, df_state, audio)
        torchaudio.save(output_path, enhanced, sr)
        return jsonify({ "outputPath": output_path })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: scene detection ────────────────────────────────────────────────
@app.route('/detect-scenes', methods=['POST'])
def detect_scenes():
    try:
        from scenedetect import open_video, SceneManager
        from scenedetect.detectors import ContentDetector
        data = request.json
        video_path = data['videoPath']
        threshold = data.get('threshold', 27.0)
        
        video = open_video(video_path)
        scene_manager = SceneManager()
        scene_manager.add_detector(ContentDetector(threshold=threshold))
        scene_manager.detect_scenes(video)
        
        scenes = scene_manager.get_scene_list()
        result = [{ "start": s[0].get_seconds(), "end": s[1].get_seconds() } for s in scenes]
        return jsonify({ "scenes": result, "sceneCount": len(result) })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: CLIP scoring (image) ───────────────────────────────────────────
@app.route('/clip-score', methods=['POST'])
def clip_score():
    try:
        data = request.json
        image_path = data['imagePath']
        queries = data['queries']
        
        def load_clip():
            import clip as openai_clip
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model, preprocess = openai_clip.load("ViT-B/32", device=device)
            return (model, preprocess, openai_clip, torch, device)
        
        model, preprocess, clip_lib, torch, device = get_cached('clip', load_clip)
        
        from PIL import Image
        image = preprocess(Image.open(image_path)).unsqueeze(0).to(device)
        text = clip_lib.tokenize(queries).to(device)
        
        with torch.no_grad():
            image_features = model.encode_image(image)
            text_features = model.encode_text(text)
            
            image_features /= image_features.norm(dim=-1, keepdim=True)
            text_features /= text_features.norm(dim=-1, keepdim=True)
            
            similarity = (image_features @ text_features.T).softmax(dim=-1)
        
        scores = similarity[0].tolist()
        return jsonify({ "scores": dict(zip(queries, scores)), "best": queries[scores.index(max(scores))] })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: CLIP scoring (video) ───────────────────────────────────────────
@app.route('/clip-score-video', methods=['POST'])
def clip_score_video():
    try:
        data = request.json
        video_path = data['videoPath']
        keywords = data['keywords']
        query_text = " ".join(keywords)
        
        import cv2
        import numpy as np
        from PIL import Image
        
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return jsonify({"score": 0.0, "best_timestamp": 0.0})
            
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = total_frames / fps if fps > 0 else 0
        
        if duration <= 0:
            cap.release()
            return jsonify({"score": 0.0, "best_timestamp": 0.0})
            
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
            return jsonify({"score": 0.0, "best_timestamp": 0.0})
            
        def load_clip():
            import clip
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model, preprocess = clip.load("ViT-B/32", device=device)
            return model, preprocess, device, torch
            
        model, preprocess, device, torch = get_cached('clip', load_clip)
        
        with torch.no_grad():
            stacked = torch.stack([preprocess(img) for img in frames]).to(device)
            image_features = model.encode_image(stacked)
            image_features = image_features / image_features.norm(dim=-1, keepdim=True)
            
            import clip
            text_token = clip.tokenize([query_text], truncate=True).to(device)
            text_feature = model.encode_text(text_token)
            text_feature = text_feature / text_feature.norm(dim=-1, keepdim=True)
            
            similarities = (text_feature @ image_features.T).cpu().numpy()[0]
            
        best_idx = int(np.argmax(similarities))
        best_score = float(similarities[best_idx])
        best_timestamp = float(timestamps[best_idx])
        
        return jsonify({"score": best_score, "best_timestamp": best_timestamp})
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: pyannote diarization ───────────────────────────────────────────
@app.route('/diarize', methods=['POST'])
def diarize():
    try:
        data = request.json
        audio_path = data['audioPath']
        min_speakers = data.get('minSpeakers')
        max_speakers = data.get('maxSpeakers')
        
        def load_pyannote():
            hf_token = os.environ.get("HF_TOKEN")
            if not hf_token:
                raise ValueError("Missing HF_TOKEN environment variable")
            from pyannote.audio import Pipeline
            pipeline = Pipeline.from_pretrained(
                "pyannote/speaker-diarization-3.1",
                use_auth_token=hf_token
            )
            import torch
            if torch.cuda.is_available():
                pipeline.to(torch.device("cuda"))
            return pipeline
        
        pipeline = get_cached('pyannote', load_pyannote)
        
        kwargs = {}
        if min_speakers is not None: kwargs["min_speakers"] = int(min_speakers)
        if max_speakers is not None: kwargs["max_speakers"] = int(max_speakers)
        
        diarization = pipeline(audio_path, **kwargs)
        
        segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            segments.append({
                "start": turn.start,
                "end": turn.end,
                "speaker": speaker
            })
            
        speaker_count = len(set(s["speaker"] for s in segments)) if segments else 0
        return jsonify({
            "segments": segments,
            "speakerCount": speaker_count
        })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: emotion scoring ────────────────────────────────────────────────
@app.route('/emotion-score', methods=['POST'])
def emotion_score():
    try:
        data = request.json
        audio_path = data['audioPath']
        
        def load_emotion():
            from funasr import AutoModel
            return AutoModel(model="iic/emotion2vec_plus_base")
            
        model = get_cached('emotion2vec', load_emotion)
        result = model.generate(audio_path, granularity="utterance", extract_embedding=False)
        
        emotions = []
        for item in result:
            raw_start = item.get("start", 0)
            raw_end = item.get("end", 0)
            if raw_start > 3600: # highly likely milliseconds
                start = raw_start / 1000.0
                end = raw_end / 1000.0
            else:
                start = raw_start
                end = raw_end
                
            label = item["labels"][0] if "labels" in item else (item.get("emotion") or "neutral")
            score = item["scores"][0] if "scores" in item else item.get("confidence", 1.0)
            
            emotions.append({
                "time": round((start + end) / 2.0, 3),
                "emotion": label,
                "score": score
            })
            
        return jsonify({"emotions": emotions})
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Route: Florence-2 tagging ─────────────────────────────────────────────
@app.route('/florence-tag', methods=['POST'])
def florence_tag():
    try:
        data = request.json
        asset_path = data['assetPath']
        
        MODEL_ID = "microsoft/Florence-2-base"
        
        def load_florence():
            import torch
            from transformers import AutoProcessor, AutoModelForCausalLM
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model = AutoModelForCausalLM.from_pretrained(
                MODEL_ID,
                trust_remote_code=True,
                torch_dtype=torch.float16 if device == "cuda" else torch.float32
            ).to(device)
            processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)
            return model, processor, device
            
        model, processor, device = get_cached('florence', load_florence)
        
        is_video = asset_path.lower().endswith(('.mp4', '.mov', '.avi', '.mkv', '.webm'))
        import cv2
        from PIL import Image
        
        if is_video:
            cap = cv2.VideoCapture(asset_path)
            if not cap.isOpened():
                return jsonify({"tags": []})
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            middle_frame = total_frames // 2
            cap.set(cv2.CAP_PROP_POS_FRAMES, middle_frame)
            ok, frame = cap.read()
            cap.release()
            if not ok:
                return jsonify({"tags": []})
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = Image.fromarray(rgb)
        else:
            try:
                image = Image.open(asset_path)
            except Exception:
                return jsonify({"tags": []})
                
        import torch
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
        
        clean = caption.lower()
        clean = "".join([c if c.isalnum() or c.isspace() else " " for c in clean])
        words = clean.split()
        tags = [w for w in words if w not in stopwords and len(w) > 2]
        tags = list(set(tags))
        
        return jsonify({"tags": tags, "caption": caption})
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Subprocess Delegation routes for non-model/FFmpeg tasks ───────────────
@app.route('/separate-vocals', methods=['POST'])
def separate_vocals():
    try:
        data = request.json
        audio_path = data['audioPath']
        output_dir = data['outputDir']
        
        from pathlib import Path
        import uuid
        
        output_path = Path(output_dir)
        output_path.mkdir(parents=True, exist_ok=True)
        
        def load_demucs():
            import demucs.api
            return demucs.api.Separator(model="htdemucs")
            
        separator = get_cached('demucs', load_demucs)
        
        import torchaudio
        origin, separated = separator.separate_audio_file(audio_path)
        
        vocals = separated["vocals"]
        vocals_path = output_path / f"{uuid.uuid4()}_vocals.wav"
        torchaudio.save(str(vocals_path), vocals.cpu(), origin.samplerate)
        
        instrumental = separated["drums"] + separated["bass"] + separated["other"]
        instrumental_path = output_path / f"{uuid.uuid4()}_no_vocals.wav"
        torchaudio.save(str(instrumental_path), instrumental.cpu(), origin.samplerate)
        
        return jsonify({
            "vocalsPath": str(vocals_path),
            "instrumentalPath": str(instrumental_path)
        })
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

@app.route('/audio-duck', methods=['POST'])
def audio_duck():
    try:
        data = request.json
        speech_path = data['speechPath']
        music_path = data['musicPath']
        output_path = data['outputPath']
        duck_level = data.get('duckLevel', 0.15)
        
        script_path = os.path.join(os.path.dirname(__file__), 'audio_duck.py')
        result = subprocess.run(
            [sys.executable, script_path, speech_path, music_path, output_path, str(duck_level)],
            capture_output=True, text=True
        )
        if result.returncode != 0:
            return jsonify({ "error": result.stderr or result.stdout }), 500
        
        return jsonify(json.loads(result.stdout.strip()))
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

@app.route('/smart-reframe', methods=['POST'])
def smart_reframe():
    try:
        data = request.json
        video_path = data['videoPath']
        output_path = data['outputPath']
        target_aspect = data['targetAspect']
        
        script_path = os.path.join(os.path.dirname(__file__), 'smart_reframe.py')
        result = subprocess.run(
            [sys.executable, script_path, video_path, output_path, target_aspect],
            capture_output=True, text=True
        )
        if result.returncode != 0:
            return jsonify({ "error": result.stderr or result.stdout }), 500
        
        return jsonify(json.loads(result.stdout.strip()))
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

@app.route('/remove-silence', methods=['POST'])
def remove_silence():
    try:
        data = request.json
        video_path = data['videoPath']
        output_path = data['outputPath']
        threshold_db = data.get('thresholdDb', -35.0)
        min_duration = data.get('minDuration', 0.5)
        
        script_path = os.path.join(os.path.dirname(__file__), 'remove_silence.py')
        result = subprocess.run(
            [sys.executable, script_path, video_path, output_path, str(threshold_db), str(min_duration)],
            capture_output=True, text=True
        )
        if result.returncode != 0:
            return jsonify({ "error": result.stderr or result.stdout }), 500
        
        return jsonify(json.loads(result.stdout.strip()))
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

@app.route('/change-tone', methods=['POST'])
def change_tone():
    try:
        data = request.json
        audio_path = data['audioPath']
        output_path = data['outputPath']
        tone_name = data['toneName']
        
        script_path = os.path.join(os.path.dirname(__file__), 'change_tone.py')
        result = subprocess.run(
            [sys.executable, script_path, audio_path, output_path, str(tone_name)],
            capture_output=True, text=True
        )
        if result.returncode != 0:
            return jsonify({ "error": result.stderr or result.stdout }), 500
        
        return jsonify(json.loads(result.stdout.strip()))
    except Exception as e:
        return jsonify({ "error": str(e), "traceback": traceback.format_exc() }), 500

# ── Start ─────────────────────────────────────────────────────────────────
if __name__ == '__main__':
    port = int(os.environ.get('CLIPAI_PYTHON_PORT', '5001'))
    print(f"[clipai_server] Starting on port {port}", flush=True)
    app.run(host='127.0.0.1', port=port, threaded=True, debug=False)
