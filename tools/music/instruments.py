"""Coda's offline studio. All times in scores are quarter notes, all pitches MIDI."""
from pathlib import Path
import subprocess

import numpy as np
from numpy import exp, sin, pi
from scipy import signal
from scipy.ndimage import uniform_filter1d

RATE = 44100
TAU = pi * 2
OUT = Path(__file__).resolve().parents[2] / "examples/music/assets"


def timeline(length):
    return np.arange(round(RATE * length), dtype=np.float32) / RATE


def eq(x, hz, kind="lowpass", order=2):
    return signal.sosfilt(signal.butter(order, hz, btype=kind, output="sos", fs=RATE),
                          x, axis=0).astype("f")


def gate(t, length, attack, release):
    return (1 - exp(-t / attack)) * exp(-np.maximum(t - length, 0) / release)


def instrument(rng, kind, f, length, strength):
    """Loose physical models and subtractive/additive voices, each with its own release."""
    def noise():
        return rng.standard_normal(len(t), dtype=np.float32)

    if kind in ("rhodes", "bell"):
        bell = kind == "bell"
        t = timeline(length + (3.5 if bell else .86))
        a = t * TAU * f
        wood = sin(a + (.6 + strength) * exp(-t * 8) * sin(a * (2.31 if bell else 2.001)))
        tine = sin(a * 4.008 + .3 * sin(a * 3.01)) * exp(-t * (1.5 if bell else 14))
        body = .68 * wood + .23 * sin(.9994 * a) + (.12 + strength * .38) * tine
        return body * (.96 + .04 * sin(30 * t)) * exp(-t * .97) * gate(t, length, .004, .66 if bell else .14)

    if kind in ("finger", "felt", "guitar", "nylon", "upright"):
        piano = kind == "felt"
        bass = kind in ("finger", "upright")
        release = .28 if piano else .058 if bass else .095
        t = timeline(length + 6 * release)
        # Sharp at the attack, falling back onto the fret as tension eases.
        a = f * TAU * (t + (1 - exp(-t * 35)) * (.0006 if bass else .00012))
        contact = rng.uniform(.115, .215) if not piano else .136
        stiff = .00019 if piano else .000052
        damp = {"finger": 2.1, "upright": 3.9, "felt": .63 + .0005 * f,
                "guitar": 1.85, "nylon": 1.48}[kind]
        y = np.zeros_like(t)
        for n in range(1, min(int(13800 / f), 13 if piano else 18)):
            partial = a * n * (1 + stiff * (n * n - 1))**.5
            color = (.52 + .48 * strength) if n > 2 else 1
            c = sin(n * contact * pi) * color / (sin(contact * pi) * n**(1.32 if piano else 1.22))
            if bass and n > 1:
                c *= .57
            if kind == "nylon" and n > 1:
                c *= .68
            wave = sin(partial)
            if piano:
                wave = .54 * wave + .27 * sin(partial * 1.00094) + .19 * sin(partial * .9989)
            y += wave * (c * exp(-t * (damp + .16 * (n - 1)**1.42)))
        # Felt hammers and finger attacks, with sympathetic soundboard resonances.
        r = noise()
        click = eq(r, 1300 if bass or piano else 4200) * exp(-t * (180 if piano else 97))
        bloom = (eq(r, (88, 310), "bandpass") + .35 * eq(r, (410, 850), "bandpass")) * exp(-t * 17)
        return (y + .55 * click + .79 * bloom) * gate(t, length, .0018, release)

    if kind == "sub":
        t = timeline(length + .24)
        a = TAU * f * (t + .00086 * (1 - exp(-77 * t)))
        body = sin(a) + .35 * sin(a * 2) + .16 * sin(a * 3.001)
        pluck = (sin(4 * a) + .6 * sin(7 * a)) * exp(-t * 15)
        return np.tanh(1.25 * (body + .5 * pluck)) * gate(t, length, .003, .034)

    if kind in ("choir", "strings", "cloud"):
        cloud = kind == "cloud"
        release = 1.43 if cloud else .4
        t = timeline(length + 5 * release)
        a = TAU * f * (t + .00026 * sin(t * 2.3 + rng.uniform(-pi, pi)))
        y = np.zeros_like(a)
        for n in range(1, 9 if kind == "strings" else 5):
            q = a * n + rng.uniform(-pi, pi)
            y += ((sin(q * .9969) + sin(q * 1.0031) + .8 * sin(q)) *
                  (.48 / n**(1.13 if kind == "strings" else 1.72)))
        return y * gate(t, length, .77 if cloud else .15, release)

    if kind in ("lead", "reed", "pluck"):
        t = timeline(length + .68)
        vib = (.00017 if kind == "reed" else .000097) * sin(33 * t) * (1 - exp(-t * 4))
        a = TAU * f * (t + vib - .0014 * (1 - exp(-21 * t)))
        if kind == "reed":
            breath = eq(noise(), (550, 2650), "bandpass")
            y = sin(a) + .18 * sin(a * 2.001) + .21 * sin(a * 3) + .091 * sin(a * 5)
            y += .092 * breath
            return y * gate(t, length, .045, .1)
        y = np.zeros_like(a)
        for n in range(1, min(16, int(12600 / f))):
            y += (sin(a * n * 1.004) + sin(a * n * .996)) * .5 / n * exp(-t * n * .8)
        rate = 7.7 if kind == "pluck" else .71
        return np.tanh(y * 1.35) * gate(t, length, .004, .093) * exp(-rate * t)
    raise ValueError(kind)


def drum(rng, name):
    t = timeline(.82)
    n = rng.standard_normal(len(t), dtype=np.float32)
    if name == "kick":
        a = TAU * (49 * t + 2.28 * (1 - exp(-55 * t)) + .19 * (1 - exp(-280 * t)))
        y = np.tanh(1.76 * sin(a)) * exp(-t * 9) + .07 * n * exp(-t * 225)
    elif name == "snare":
        y = .47 * sin(TAU * (175 * t - .42 * exp(-87 * t))) * exp(-t * 29)
        y += eq(n, (880, 9000), "bandpass") * .84 * exp(-t * 21)
    elif name == "clap":
        burst = sum(np.where(t >= d, exp((d - t) * 105), 0) for d in (0, .011, .021))
        y = eq(n, (780, 4900), "bandpass") * (.9 * burst + .47 * exp(-18 * t))
    elif name == "rim":
        y = (sin(t * TAU * 527) + .4 * sin(t * TAU * 1680) + .83 * n) * exp(-t * 109)
    elif name in ("hat", "open", "brush", "shaker"):
        k = {"hat": 61, "open": 12, "brush": 8, "shaker": 27}[name]
        y = eq(n, 1500 if name == "brush" else 6750, "highpass", 3) * exp(-k * t)
        if name in ("brush", "shaker"):
            y *= 1 - exp(-t * 62)
    else:
        raise ValueError(name)
    return y * (1 - exp(-t * 2700))


class Session:
    def __init__(self, track, title, artist, bpm, duration, space=.2, echo=0, decay=1.9, duck=0):
        self.track = track
        self.title, self.artist = title, artist
        self.rng = np.random.default_rng(track * 101)
        self.beat = 60 / bpm
        self.bands = np.zeros((3, duration * RATE, 2), dtype="f")
        self.space, self.echo, self.decay, self.duck = space, echo, decay, duck

    def place(self, bus, start, y, gain, pan):
        offset = round((start * self.beat + .018) * RATE)
        at = max(0, offset)
        length = min(len(y) + min(0, offset), self.bands.shape[1] - at)
        if length <= 0:
            return
        x = y[max(0, -offset):max(0, -offset) + length] * gain
        p = np.clip(pan, -.98, .98)
        self.bands[bus, at:at+length, 0] += x * np.sqrt(1 - p)
        self.bands[bus, at:at+length, 1] += x * np.sqrt(1 + p)

    def note(self, kind, start, pitch, length, gain, pan=0, bus=1):
        f = 440 * 2**((pitch - 69) / 12)
        sound = instrument(self.rng, kind, f, length * self.beat, min(gain * 2, 1))
        self.place(bus, start, sound, gain, pan)

    def chord(self, kind, start, notes, length, gain, spread=.55, roll=.016, pan=0):
        for i, pitch in enumerate(notes):
            p = pan + spread * (2 * i / (len(notes) - 1) - 1)
            self.note(kind, start + i * roll, pitch, length, gain * self.rng.uniform(.84, 1.05), p)

    def line(self, kind, start, notes, gain, pan=0, bus=2):
        for when, pitch, duration in notes:
            self.note(kind, start + when, pitch, duration, gain * self.rng.uniform(.87, 1.04), pan, bus)

    def hit(self, kind, start, gain, pan=0):
        self.place(0, start, drum(self.rng, kind), gain * self.rng.uniform(.87, 1.04), pan)

    def bounce(self):
        dry, bed, lead = self.bands
        if self.echo:
            delay = round(RATE * self.beat * .75)
            for i in range(1, 6):
                n = i * delay
                bed[n:] += lead[:-n, ::-1 if i % 2 else 1] * self.echo * .5**(i-1)
        wet = eq(bed + lead, (205, 7700), "bandpass")
        t = timeline(self.decay)
        for c in range(2):
            ir = self.rng.standard_normal(len(t), dtype=np.float32) * exp(-t * 6.91 / self.decay)
            ir[t < .021] = 0
            ir /= np.sqrt(np.sum(ir * ir))
            bed[:, c] += signal.oaconvolve(wet[:, c], ir)[:len(wet)] * self.space
        bed += lead
        if self.duck:
            t = timeline(len(bed) / RATE) % self.beat
            bed *= (1 - self.duck * exp(-t * 12))[:, None]
        mix = eq(dry + bed, 26, "highpass")
        # Soft bus compression with linked channels, plus a transparent true-peak margin.
        activity = np.sqrt(np.maximum(uniform_filter1d(np.mean(mix**2, axis=1), RATE // 5), 0))
        mix /= np.maximum(1, (activity / np.percentile(activity, 58))**.46)[:, None]
        mix *= .157 / np.sqrt(np.mean(mix**2))
        mix = .89 * np.tanh(mix / .89)
        mix[:441] *= np.linspace(0, 1, 441)[:, None]
        mix[-RATE * 2:] *= np.linspace(1, 0, RATE * 2)[:, None]
        OUT.mkdir(exist_ok=True, parents=True)
        cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-",
               "-c:a", "libmp3lame", "-b:a", "160k", "-metadata", "title=" + self.title,
               "-metadata", "artist=" + self.artist, str(OUT / f"{self.track}.mp3")]
        subprocess.run(cmd, input=mix.astype("<f4").tobytes(), check=True)
        print(self.track, self.title, "rendered", flush=True)
