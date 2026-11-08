import json, sys
from faster_whisper import WhisperModel

audio, saida = sys.argv[1], sys.argv[2]
m = WhisperModel("small", device="cpu", compute_type="int8")
segs, info = m.transcribe(audio, language="pt", word_timestamps=True, vad_filter=False, beam_size=5)
palavras = []
for s in segs:
    for w in s.words:
        palavras.append({"w": w.word.strip(), "ini": round(w.start, 3), "fim": round(w.end, 3)})
with open(saida, "w", encoding="utf-8") as f:
    json.dump(palavras, f, ensure_ascii=False, indent=0)
print(len(palavras), "palavras; duração", round(info.duration, 1))
