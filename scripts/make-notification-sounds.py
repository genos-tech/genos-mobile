# Genos's notification sounds, synthesised here: no samples, nothing borrowed.
# Run `python3 scripts/make-notification-sounds.py` after a change and commit the files it writes.
# Which of them there are, and the default, is modules/genos-push/sounds.json.
import math, struct, wave, os
R = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "sounds")
os.makedirs(OUT, exist_ok=True)

def tone(freq, dur, partials, attack=0.004, decay=6.0, glide=1.0, vib=0.0):
    n = int(R * dur); out = []; phase = [0.0] * len(partials)
    for i in range(n):
        t = i / R
        f = freq * (glide ** min(1.0, t / 0.09)) * (1 + vib * math.sin(2 * math.pi * 6 * t))
        v = 0.0
        for k, (mult, amp, dk) in enumerate(partials):
            phase[k] += 2 * math.pi * f * mult / R
            v += amp * math.sin(phase[k]) * math.exp(-t * decay * dk)
        out.append(v * min(1.0, t / attack) * min(1.0, (dur - t) / 0.03))
    return out

def mix(*parts):
    n = max(int(R * at) + len(s) for at, s, _ in parts); buf = [0.0] * n
    for at, s, gain in parts:
        o = int(R * at)
        for i, v in enumerate(s): buf[o + i] += v * gain
    return buf

def room(s, taps=((0.037, .22), (0.061, .15), (0.097, .09))):
    buf = s + [0.0] * int(R * 0.12)
    for d, g in taps:
        o = int(R * d)
        for i, v in enumerate(s): buf[i + o] += v * g
    return buf

def save(name, s):
    peak = max(abs(v) for v in s) or 1
    with wave.open(f"{OUT}/{name}.wav", "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(R)
        w.writeframes(b"".join(struct.pack("<h", int(v / peak * 0.72 * 32767)) for v in s))
    print(f"{name}: {len(s) / R:.2f} s")

MARIMBA = ((1, 1, 1), (4.0, .22, 3.5), (9.2, .05, 7))
BELL = ((1, 1, .7), (2.76, .35, 1.6), (5.4, .12, 3), (8.9, .05, 5))
SOFT = ((1, 1, 1), (2, .28, 1.8), (3, .08, 3))
GLASS = ((1, 1, .8), (2.01, .5, 1.3), (3.02, .18, 2.2), (6.8, .06, 6))
E5, G5, A5, B5, C5, D6, E6, C6, G4, D5 = 659.25, 783.99, 880.0, 987.77, 523.25, 1174.66, 1318.51, 1046.5, 392.0, 587.33

save("genos-rise",  room(mix((0, tone(E5, .5, MARIMBA, decay=7), 1), (.11, tone(B5, .65, MARIMBA, decay=6), .9))))
save("genos-bloom", room(mix((0, tone(C5, .7, SOFT, decay=5), .9), (.07, tone(E5, .7, SOFT, decay=5), .8), (.14, tone(G5, .8, SOFT, decay=4.5), .85), (.23, tone(D6, .7, SOFT, decay=6), .35))))
save("genos-drop",  room(mix((0, tone(G4 * 1.6, .28, ((1, 1, 1), (2, .12, 3)), decay=13, glide=1.9), 1), (.12, tone(A5 * 1.25, .35, SOFT, decay=11), .4))))
save("genos-wood",  room(mix((0, tone(D5, .2, ((1, 1, 1), (2.9, .5, 2.6), (6.1, .15, 5)), attack=.001, decay=28), 1), (.13, tone(A5, .24, ((1, 1, 1), (2.9, .4, 2.6)), attack=.001, decay=24), .9))))
save("genos-glass", room(mix((0, tone(E6, .9, GLASS, decay=5, vib=.0015), .8), (0.005, tone(B5, .9, GLASS, decay=5.5), .5))))
save("genos-spark", room(mix((0, tone(G5, .14, SOFT, decay=14), .9), (.075, tone(C6, .14, SOFT, decay=14), .9), (.15, tone(E6, .5, BELL, decay=8), .8))))
