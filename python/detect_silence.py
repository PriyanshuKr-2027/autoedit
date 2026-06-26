import sys
import json

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"silenceRanges": [], "totalSilence": 0, "count": 0}))
        return

    audio_path = sys.argv[1]
    min_duration = float(sys.argv[3]) if len(sys.argv) > 3 else 0.5

    try:
        import librosa
        y, sr = librosa.load(audio_path, sr=None)
        intervals = librosa.effects.split(y, top_db=40)

        silence_ranges = []
        previous_end = 0
        for start, end in intervals:
            start_seconds = previous_end / sr
            end_seconds = start / sr
            if end_seconds - start_seconds >= min_duration:
                silence_ranges.append({"start": start_seconds, "end": end_seconds})
            previous_end = end

        duration = len(y) / sr
        if duration - (previous_end / sr) >= min_duration:
            silence_ranges.append({"start": previous_end / sr, "end": duration})

        total_silence = sum(item["end"] - item["start"] for item in silence_ranges)
        print(json.dumps({
            "silenceRanges": silence_ranges,
            "totalSilence": total_silence,
            "count": len(silence_ranges)
        }))
    except Exception as e:
        # Fallback if librosa is not installed or loading fails
        print(json.dumps({
            "silenceRanges": [],
            "totalSilence": 0,
            "count": 0,
            "error": str(e)
        }))

if __name__ == "__main__":
    main()
