import sys
import json
from funasr import AutoModel


def main():
    audio_path = sys.argv[1]

    model = AutoModel(model="iic/emotion2vec_plus_base")
    result = model.generate(audio_path, granularity="utterance", extract_embedding=False)

    # result contains per-utterance emotion predictions with timestamps
    segments = []
    for item in result:
        segments.append({
            "start": item.get("start", 0),
            "end": item.get("end", 0),
            "emotion": item["labels"][0],       # e.g. "happy", "angry", "neutral"
            "confidence": item["scores"][0],
        })

    print(json.dumps({"segments": segments}))


if __name__ == "__main__":
    main()
