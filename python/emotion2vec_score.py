import sys
import json

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"emotions": [], "error": "Missing audio path argument"}))
        return

    audio_path = sys.argv[1]

    try:
        from funasr import AutoModel
        model = AutoModel(model="iic/emotion2vec_plus_base")
        result = model.generate(audio_path, granularity="utterance", extract_embedding=False)

        emotions = []
        for item in result:
            start = item.get("start", 0) / 1000.0  # check if funasr outputs ms or seconds. If seconds, don't divide.
            end = item.get("end", 0) / 1000.0
            # Some versions of funasr output start/end in milliseconds. Let's make sure it's in seconds.
            # If start is > 1000 for a short clip, it's likely ms. Let's inspect/check or keep it robust.
            # Usually funasr output is in seconds or ms. Let's format:
            # item["start"] and item["end"] in emotion2vec are typically in milliseconds.
            # Let's check if the values are large.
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

        print(json.dumps({"emotions": emotions}))
    except Exception as e:
        print(json.dumps({
            "emotions": [],
            "error": str(e)
        }))

if __name__ == "__main__":
    main()
