import sys
import json
import os

def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Missing arguments"}))
        sys.exit(1)
        
    audio_path = sys.argv[1]
    language_arg = sys.argv[2]
    
    language = None if language_arg == "auto" else language_arg
    
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print(json.dumps({"error": "faster_whisper not installed"}))
        sys.exit(1)

    download_root = os.environ.get("CLIPAI_MODELS_DIR") or os.environ.get("HF_HOME")
    model_size = "small"
    
    try:
        model = WhisperModel(model_size, device="auto", compute_type="int8", download_root=download_root)
        
        segments, info = model.transcribe(
            audio_path,
            language=language,
            word_timestamps=True,
            vad_filter=True
        )
        
        words = []
        segment_list = []
        
        for segment in segments:
            segment_list.append({
                "text": segment.text.strip(),
                "start": segment.start,
                "end": segment.end
            })
            if segment.words:
                for word in segment.words:
                    words.append({
                        "word": word.word.strip(),
                        "start": word.start,
                        "end": word.end,
                        "confidence": getattr(word, 'probability', None)
                    })
                    
        print(json.dumps({
            "words": words,
            "segments": segment_list,
            "language": info.language
        }))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    main()
