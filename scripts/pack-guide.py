"""Pack locally prepared stems into a private, edition-bound rehearsal asset."""

import base64
import json
import sys
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly

guide = {}
clips = {}
for path in sys.argv[2:]:
    source = Path(path)
    line = json.loads(source.read_text())
    spec = {key: line[key] for key in ("hash", "tempoScale")}
    if guide and spec != guide:
        raise ValueError("All sections must use the same edition and tempo")
    guide = spec
    sr, audio = read(source.with_suffix(".wav"))
    if sr != 44100 or audio.ndim != 1 or abs(len(audio) - line["duration"] * sr) > 2:
        raise ValueError("Wrong track length or sample format")
    audio = resample_poly(audio.astype(float) / 32768, 1, 2)
    rms = np.sqrt(np.mean(audio[audio**2 > 0.0001] ** 2))
    if not np.isfinite(rms):
        raise ValueError("Empty guide")
    audio = np.clip(audio * min(0.115 / rms, 0.96 / np.max(abs(audio))), -1, 1)
    pcm = np.rint(
        np.sign(audio) * np.log1p(255 * np.abs(audio)) / np.log(256) * 127
    ).astype("int8")
    for note in line["events"]:
        if note["id"] in clips:
            raise ValueError("Duplicate note ID, check the selected voices")
        part = pcm[round(note["start"] * 22050) : round(note["end"] * 22050)]
        clips[note["id"]] = base64.b64encode(part).decode()

if not clips:
    raise ValueError("Pass an output file and at least one prepared line")
target = Path(sys.argv[1])
temp = target.with_name(target.name + ".tmp")
temp.write_text(json.dumps(dict(**guide, clips=clips), separators=(",", ":")))
temp.replace(target)
