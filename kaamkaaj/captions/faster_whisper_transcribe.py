import sys, json
from faster_whisper import WhisperModel

def main():
    audio_path = sys.argv[1]
    model_size = "small"
    language = None
    for i, arg in enumerate(sys.argv):
        if arg == "--model": model_size = sys.argv[i+1]
        if arg == "--language" and sys.argv[i+1] != "auto": language = sys.argv[i+1]

    import os
    download_root = os.environ.get("CLIPAI_MODELS_DIR")
    model = WhisperModel(model_size, device="auto", compute_type="int8", download_root=download_root)


    segments, info = model.transcribe(
        audio_path,
        language=language,
        word_timestamps=True,
        vad_filter=True,  # Silero VAD — trims silence automatically
    )

    words = []
    for segment in segments:
        for word in segment.words:
            words.append({"word": word.word.strip(), "start": word.start, "end": word.end})

    print(json.dumps({
        "words": words,
        "language": info.language,
        "duration": info.duration,
    }))

if __name__ == "__main__":
    main()
