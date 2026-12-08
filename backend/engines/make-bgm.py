"""Generate four royalty-free background music beds for the demo (numpy only)."""
import os
import wave

import numpy as np

# backend/engines/<script>.py -> repository root
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.environ.get("VOICESTAGE_DATA")
OUT = (
    os.path.join(os.path.abspath(DATA), "media", "bgm")
    if DATA
    else os.path.join(ROOT, "data", "media", "bgm")
)
os.makedirs(OUT, exist_ok=True)

SR = 44100


def note(name):
    names = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}
    pitch = name[:-1]
    octave = int(name[-1])
    return 440.0 * 2 ** ((names[pitch] + (octave - 4) * 12 - 9) / 12)


def adsr(n, attack=0.01, decay=0.1, sustain=0.7, release=0.2):
    total = n / SR
    env = np.zeros(n)
    a = max(1, int(attack * SR))
    d = max(1, int(decay * SR))
    r = max(1, int(release * SR))
    s = max(0, n - a - d - r)
    env[:a] = np.linspace(0, 1, a)
    env[a:a + d] = np.linspace(1, sustain, d)
    env[a + d:a + d + s] = sustain
    if r < n - a - d:
        env[n - r:] = np.linspace(sustain, 0, r)
    return env


def pluck(freq, duration, harmonic=0.35, bright=0.5):
    n = int(duration * SR)
    t = np.arange(n) / SR
    wave_data = np.sin(2 * np.pi * freq * t)
    wave_data += harmonic * np.sin(2 * np.pi * freq * 2 * t)
    wave_data += harmonic * bright * np.sin(2 * np.pi * freq * 3 * t)
    env = np.exp(-t * 4.5)
    return wave_data * env


def pad(freqs, duration, detune=0.12):
    n = int(duration * SR)
    t = np.arange(n) / SR
    signal = np.zeros(n)
    for freq in freqs:
        for offset in (-detune, 0, detune):
            signal += np.sin(2 * np.pi * (freq + offset) * t + np.random.rand() * 0.4)
    signal /= len(freqs) * 3
    env = np.minimum(1, t / 0.8) * np.minimum(1, (duration - t) / 0.9)
    return signal * np.clip(env, 0, 1)


def kick(duration=0.35):
    n = int(duration * SR)
    t = np.arange(n) / SR
    freq = 110 * np.exp(-t * 22) + 42
    signal = np.sin(2 * np.pi * freq * t)
    return signal * np.exp(-t * 9)


def hat(duration=0.06):
    n = int(duration * SR)
    t = np.arange(n) / SR
    noise = np.random.randn(n)
    signal = noise * np.exp(-t * 70)
    # high pass
    signal = np.diff(signal, prepend=0)
    return signal * 0.5


def delay(signal, seconds=0.28, feedback=0.28, mix=0.25):
    delay_samples = int(seconds * SR)
    out = signal.copy()
    for repeat in range(1, 4):
        shift = delay_samples * repeat
        if shift >= len(signal):
            break
        out[shift:] += signal[:-shift] * (feedback ** repeat) * mix
    return out


def place(track, start, signal, gain=1.0, pan=0.0):
    index = int(start * SR)
    end = min(len(track), index + len(signal))
    if index >= len(track):
        return
    chunk = signal[: end - index] * gain
    if track.ndim == 2:
        track[index:end, 0] += chunk * (1 - max(0, pan))
        track[index:end, 1] += chunk * (1 + min(0, pan))
    else:
        track[index:end] += chunk


def reverb(signal, seconds=1.2, mix=0.3):
    out = signal.copy()
    for delay_seconds, gain in ((0.113, 0.32), (0.191, 0.22), (0.277, 0.15), (0.413, 0.1)):
        shift = int(delay_seconds * SR)
        if shift < len(signal):
            out[shift:] += signal[:-shift] * gain * mix
    out = np.convolve(out, np.ones(3) / 3, mode="same")
    return out


CHORDS = {
    "Am7": ["A3", "C4", "E4", "G4"],
    "Fmaj7": ["F3", "A3", "C4", "E4"],
    "Cmaj7": ["C3", "E3", "G3", "B3"],
    "G": ["G3", "B3", "D4", "F4"],
    "Dm7": ["D3", "F3", "A3", "C4"],
    "Em7": ["E3", "G3", "B3", "D4"],
}


def make_track(name, bpm, progression, bars, style, duration=None, seed=1):
    np.random.seed(seed)
    beat = 60 / bpm
    bar = beat * 4
    total = duration or bar * bars
    n = int(total * SR)
    track = np.zeros((n, 2))
    bass = np.zeros(n)

    for bar_index in range(bars):
        chord_name = progression[bar_index % len(progression)]
        start = bar_index * bar
        freqs = [note(name_) for name_ in CHORDS[chord_name]]
        # pad
        pad_signal = pad(freqs, bar + 0.6)
        pan = -0.1 if bar_index % 2 == 0 else 0.1
        place(track, start, pad_signal, gain=0.32, pan=pan)
        place(bass, start, pluck(freqs[0] / 2, bar, harmonic=0.2), gain=0.35)

        if style in ("lofi", "beat"):
            # arpeggio
            pattern = [0, 2, 1, 3, 2, 1, 3, 1]
            for step in range(8):
                note_freq = freqs[pattern[step]]
                place(track, start + step * beat / 2, pluck(note_freq * 2, 0.5, harmonic=0.25), gain=0.18, pan=-0.2)
            # drums
            for step in range(4):
                if step in (0, 2):
                    place(track, start + step * beat, kick(), gain=0.5)
                place(track, start + step * beat + beat / 2, hat(), gain=0.18, pan=0.25)
        elif style == "cinematic":
            melody = [0, 3, 2, 1]
            for step in range(4):
                if bar_index % 2 == 0:
                    place(track, start + step * beat, pluck(freqs[melody[step]] * 2, 1.2, harmonic=0.4), gain=0.13, pan=0.2)
            place(track, start, kick(0.6), gain=0.2)
        elif style == "ambient":
            for step in range(2):
                place(track, start + step * beat * 2, pluck(freqs[(bar_index + step) % len(freqs)] * 2, 2.4, harmonic=0.3), gain=0.1, pan=0.3 if step else -0.3)

        # simple bass
        place(bass, start, np.sin(2 * np.pi * freqs[0] / 2 * np.arange(int(bar * SR)) / SR) * 0.08, gain=1.0)

    # gentle noise floor (vinyl), filtered
    noise = np.random.randn(n) * 0.006
    noise = np.convolve(noise, np.ones(8) / 8, mode="same")
    track[:, 0] += noise
    track[:, 1] += np.roll(noise, 128)

    mixed = track + np.stack([bass, bass], axis=1) * 0.9

    # reverb + fades
    left = reverb(mixed[:, 0])[:n]
    right = reverb(mixed[:, 1])[:n]
    out = np.stack([left, right], axis=1)
    fade = int(1.2 * SR)
    out[:fade] *= np.linspace(0, 1, fade)[:, None]
    out[-fade:] *= np.linspace(1, 0, fade)[:, None]
    out *= 0.7 / (np.max(np.abs(out)) + 1e-9)

    path = os.path.join(OUT, f"{name}.wav")
    with wave.open(path, "w") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes((out * 32767).astype(np.int16).tobytes())
    print("wrote", path, f"{total:.1f}s")
    return path


def main():
    make_track("morning", 84, ["Cmaj7", "Am7", "Fmaj7", "G"], 20, "lofi", seed=3)
    make_track("night", 60, ["Am7", "Fmaj7", "Cmaj7", "G"], 16, "ambient", seed=7)
    make_track("pulse", 100, ["Am7", "Fmaj7", "Cmaj7", "G"], 24, "beat", seed=11)
    make_track("story", 72, ["Dm7", "Fmaj7", "Cmaj7", "G"], 18, "cinematic", seed=19)


if __name__ == "__main__":
    main()
