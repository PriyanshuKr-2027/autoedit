import sys
import json
import os

def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Missing arguments"}))
        sys.exit(1)
        
    audio_path = sys.argv[1]
    model_path = sys.argv[2]
    
    try:
        from pywhispercpp.model import Model
    except ImportError:
        print(json.dumps({"error": "pywhispercpp not installed"}))
        sys.exit(1)

    try:
        model = Model(model_path)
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
                        
        print(json.dumps({
            "words": words,
            "segments": segment_list,
            "language": "en"
        }))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    main()
