import json
import sys

import librosa


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: librosa_beat.py audioPath [--energy]")

    audio_path = sys.argv[1]
    include_energy = "--energy" in sys.argv
    y, sr = librosa.load(audio_path, sr=None)
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
    
    try:
        if hasattr(tempo, '__len__') and len(tempo) > 0:
            tempo_val = float(tempo[0])
        else:
            tempo_val = float(tempo)
    except Exception:
        tempo_val = 120.0
        
    result = {"bpm": round(tempo_val, 1), "beats": beat_times}

    if include_energy:
        rms = librosa.feature.rms(y=y, frame_length=sr, hop_length=sr)[0]
        result["energyBySecond"] = [float(value) for value in rms]

    print(json.dumps(result))


if __name__ == "__main__":
    main()
