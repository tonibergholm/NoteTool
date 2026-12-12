"""Render one English rehearsal line with a user-installed CHiAKi v1.8.1 voicebank."""

import json
import sys
from pathlib import Path
import numpy as np
import onnxruntime as rt
from scipy.io.wavfile import write
from scipy.ndimage import gaussian_filter1d

BANK = Path(sys.argv[1])
RATE, HOP = 44100, 512
FPS = RATE / HOP
options = rt.SessionOptions()
options.intra_op_num_threads = 4
options.log_severity_level = 3


def session(file):
    return rt.InferenceSession(
        str(BANK / file), options, providers=["CPUExecutionProvider"]
    )


pitch_ling = session("files/linguistic-pitch.onnx")
predict = session("files/pitch.onnx")
ling = session("files/linguistic-variance.onnx")
variance = session("files/variance.onnx")
acoustic = session("files/acoustic.onnx")
vocoder = session("dsvocoder/chiaki_vocoder_2026.12.1.onnx")
tokens = json.loads((BANK / "files/phonemes.json").read_text())
symbol = dict(
    zip(
        "AaEeIiOoUuV@RFYJCSZTDNXh",
        "aa ae eh ey ih iy ao ow uh uw ah ax er eh iy jh ch sh zh th dh ng k hh".split(),
    )
)
diphthongs = {"aI": "ay", "aU": "aw", "OI": "oy", "eI": "ey", "oU": "ow"}
vowels = set("AaEeIiOoUuV@RFY")


def phones(text):
    result = []
    while text:
        pair = text[:2]
        if pair in diphthongs:
            result.append((diphthongs[pair], True))
            text = text[2:]
        else:
            c, text = text[0], text[1:]
            result.append((symbol.get(c, c), c in vowels))
    return result


def embed(folder, frames):
    speaker = np.fromfile(BANK / folder / "embeds/chiaki.emb", dtype="<f4")
    return np.broadcast_to(speaker, (1, frames, 384)).copy()


def render(notes, origin, frames):
    ids, langs, dur = [], [], []
    pitch = np.zeros(frames, dtype=np.float32)
    cursor = 0

    def append(label, length):
        if length > 0:
            ids.append(tokens[label])
            langs.append(3 if label.startswith("en/") else 0)
            dur.append(length)

    for event in notes:
        start = round(event["start"] * FPS) - origin
        end = round(event["end"] * FPS) - origin
        append("SP", start - cursor)
        sounds = phones(event["phones"])
        length = end - start
        if length < len(sounds):
            sounds = [next(x for x in sounds if x[1])]
        nucleus = next(i for i, x in enumerate(sounds) if x[1])
        lengths = [
            0 if i == nucleus else 6 if s in ("s", "z", "sh", "jh", "ng") else 4
            for i, (s, _) in enumerate(sounds)
        ]
        while sum(lengths) > max(len(sounds) - 1, int(length * 0.57)):
            lengths[np.argmax(lengths)] -= 1
        lengths[nucleus] = length - sum(lengths)
        for (s, _), n in zip(sounds, lengths):
            append(s if s == "hh" else "en/" + s, n)
        pitch[start:end] = event["midi"]
        cursor = end
    append("SP", frames - cursor)
    assert sum(dur) == frames
    voiced = np.flatnonzero(pitch)
    x = np.arange(frames)
    base = np.interp(x, voiced, pitch[voiced])
    midi = gaussian_filter1d(base, 1.55) + 0.09 * np.sin(x / FPS * 31.5)
    midi = np.array([midi], np.float32)
    ph = dict(
        tokens=np.array([ids]), languages=np.array([langs]), ph_dur=np.array([dur])
    )
    # Allow expressive transitions while keeping the score as tuning reference.
    boundaries = np.r_[0, np.flatnonzero(np.diff(pitch)) + 1, frames]
    note_midi = np.array([base[boundaries[:-1]]], dtype=np.float32)
    pitch_curve = predict.run(
        None,
        dict(
            encoder_out=pitch_ling.run(None, ph)[0],
            ph_dur=ph["ph_dur"],
            note_midi=note_midi,
            note_dur=np.diff(boundaries)[None, :],
            pitch=midi,
            expr=np.ones_like(midi),
            retake=np.ones_like(midi, dtype=bool),
            spk_embed=embed("dspitch", frames),
            steps=np.array(10),
        ),
    )[0]
    delta = pitch_curve - midi
    # Keep scoops and vibrato, but constrain drift for intonation practice.
    for event in notes:
        start = round(event["start"] * FPS) - origin
        end = round(event["end"] * FPS) - origin
        region = delta[:, start:end]
        region -= np.median(region)
    midi += 0.52 * np.clip(delta, -0.85, 0.85)
    f0 = 440 * 2 ** ((midi - 69) / 12)
    enc = ling.run(None, ph)[0]
    zeros = np.zeros_like(midi)
    breath, tension = variance.run(
        None,
        dict(
            encoder_out=enc,
            ph_dur=ph["ph_dur"],
            pitch=midi,
            breathiness=zeros,
            tension=zeros,
            retake=np.ones((1, frames, 2), bool),
            spk_embed=embed("dsvariance", frames),
            steps=np.array(16),
        ),
    )
    mel = acoustic.run(
        None,
        dict(
            tokens=ph["tokens"],
            languages=ph["languages"],
            durations=ph["ph_dur"],
            f0=f0,
            tension=tension,
            breathiness=breath,
            gender=zeros,
            velocity=zeros + 1,
            spk_embed=embed("", frames),
            depth=np.array(0.3, np.float32),
            steps=np.array(12),
        ),
    )[0]
    return vocoder.run(None, dict(mel=mel, f0=f0))[0].reshape(-1)


def track(data):
    audio = np.zeros(round(data["duration"] * RATE), np.float32)
    events = data["events"]
    i = 0
    while i < len(events):
        j = i + 1
        while (
            j < len(events)
            and events[j]["end"] - events[i]["start"] < 10
            and events[j]["start"] - events[j - 1]["end"] < 0.55
        ):
            j += 1
        first = round(events[i]["start"] * FPS)
        last = round(events[j - 1]["end"] * FPS)
        pad = 22
        samples = render(events[i:j], first - pad, last - first + 2 * pad)
        begin = max(0, first * HOP - 800)
        end = min(len(audio), last * HOP + 1200)
        k = begin - (first - pad) * HOP
        clip = samples[k : k + end - begin].copy()
        fade = np.linspace(0, 1, min(900, len(clip) // 2))
        clip[: len(fade)] *= fade
        clip[-len(fade) :] *= fade[::-1]
        audio[begin:end] += clip
        print(
            data["partId"],
            j,
            len(events),
            round(float(np.max(abs(clip))), 3),
            flush=True,
        )
        i = j
    return audio


for path in sys.argv[2:]:
    source = Path(path)
    if source.suffix != ".json":
        raise ValueError("Pass prepared event JSON files")
    audio = track(json.loads(source.read_text()))
    peak = np.max(abs(audio))
    if not np.isfinite(peak) or peak < 0.001:
        raise ValueError("No valid audio generated")
    write(source.with_suffix(".wav"), RATE, (audio * 30000 / peak).astype(np.int16))
