import sys
import json
import os

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"segments": [], "speakerCount": 0, "error": "Missing audio path argument"}))
        return

    audio_path = sys.argv[1]
    min_speakers = None
    max_speakers = None
    
    for i, arg in enumerate(sys.argv):
        if arg == "--minSpeakers" and i + 1 < len(sys.argv): 
            min_speakers = int(sys.argv[i+1])
        if arg == "--maxSpeakers" and i + 1 < len(sys.argv): 
            max_speakers = int(sys.argv[i+1])

    hf_token = os.environ.get("HF_TOKEN")
    if not hf_token:
        # Fallback if no token
        print(json.dumps({
            "segments": [],
            "speakerCount": 0,
            "error": "Missing HF_TOKEN environment variable"
        }))
        return

    try:
        from pyannote.audio import Pipeline
        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            use_auth_token=hf_token
        )

        kwargs = {}
        if min_speakers is not None: kwargs["min_speakers"] = min_speakers
        if max_speakers is not None: kwargs["max_speakers"] = max_speakers

        diarization = pipeline(audio_path, **kwargs)

        segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            segments.append({
                "start": turn.start,
                "end": turn.end,
                "speaker": speaker
            })

        speaker_count = len(set(s["speaker"] for s in segments)) if segments else 0
        print(json.dumps({
            "segments": segments,
            "speakerCount": speaker_count
        }))
    except Exception as e:
        print(json.dumps({
            "segments": [],
            "speakerCount": 0,
            "error": str(e)
        }))

if __name__ == "__main__":
    main()
