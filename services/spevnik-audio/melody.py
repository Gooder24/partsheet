#!/usr/bin/env python3
"""Melódia zo speva pre Noty v Partsheete: venv-notes/bin/python melody.py <cache/<id>>

Číta vocals.npy (spev oddelený demucsom, 16 kHz) a na stdout vypíše JSON {"notes": [[začiatok s, koniec s, MIDI], ...]},
výška nie je zaokrúhlená, lebo ladenie nahrávky sa zisťuje až z celej piesne. Noty počuje GAME (openvpi, kód MIT, váhy
CC BY-NC-SA 4.0, teda nie na zárobok), sieť na prepis spevu: najprv nájde hranice nôt, potom výšku každej z nich.
Číta sa najviac 150 s od prvého spevu, sloha s refrénom sa do nich zmestí. Výsledok ostáva v melody-game.json.
Jednohlasnú linku, takty a ABC z toho skladá Partsheet (apps/web/src/lib/notes/melody.ts).
"""
import json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, 'models', 'game', 'GAME-1.0.3-medium-onnx')
SR = 44100          # na tom sa GAME učil
HOP = SR // 100
LONGEST = 18        # s, dlhší úsek naraz by zabral priveľa pamäte
MOST = 150          # s
STEPS = 8           # koľkokrát sieť spresní hranice nôt
THREADS = int(os.environ.get('SPEVNIK_AUDIO_THREADS', '4'))


def pieces(y):
    """Úseky speva medzi tichami, najviac LONGEST s, ako (začiatok, koniec) vo vzorkách."""
    n = len(y) // HOP
    rms = np.sqrt((y[:n * HOP].reshape(n, HOP) ** 2).mean(1) + 1e-12)
    loud = rms > max(0.004, np.percentile(rms, 95) * 0.05)
    first = int(np.argmax(loud)) if loud.any() else 0
    n = min(n, first + MOST * 100)
    out, i = [], 0
    while i < n:
        if not loud[i]:
            i += 1
            continue
        j = last = i
        while j < n and j - last < 40 and j - i < LONGEST * 100:
            if loud[j]:
                last = j
            j += 1
        if j - i >= LONGEST * 100:  # pridlhé: strihá sa na najtichšom mieste druhej polovice
            half = i + LONGEST * 50
            last = half + int(np.argmin(np.convolve(rms[half:j], np.ones(9) / 9, 'same')))
        if last - i > 15:
            out.append((max(0, i - 10) * HOP, min(n, last + 11) * HOP))
        i = last + 1
    return out


def load():
    import onnxruntime as ort
    o = ort.SessionOptions()
    o.intra_op_num_threads = THREADS
    return {k: ort.InferenceSession(os.path.join(MODEL, k + '.onnx'), o, providers=['CPUExecutionProvider'])
            for k in ('encoder', 'segmenter', 'estimator', 'dur2bd', 'bd2dur')}


def hear(net, y):
    """Noty jedného úseku ako (začiatok s, koniec s, MIDI)."""
    dur = np.array([len(y) / SR], np.float32)
    x_seg, x_est, mask = net['encoder'].run(None, {'waveform': y[None].astype(np.float32), 'duration': dur})
    known = net['dur2bd'].run(None, {'durations': dur[None], 'maskT': mask})[0]
    b = known
    for k in range(STEPS):
        b = net['segmenter'].run(None, {
            'x_seg': x_seg, 'language': np.array([0]), 'known_boundaries': known, 'prev_boundaries': b,
            't': np.array([k / STEPS], np.float32), 'maskT': mask, 'threshold': np.array(0.2, np.float32), 'radius': np.array(2)})[0]
    d, mask_n = net['bd2dur'].run(None, {'boundaries': b, 'maskT': mask})
    there, pitch = net['estimator'].run(None, {
        'x_est': x_est, 'boundaries': b, 'maskT': mask, 'maskN': mask_n, 'threshold': np.array(0.2, np.float32)})
    t = np.concatenate([[0], np.cumsum(d[0])])
    return [(float(t[i]), float(t[i + 1]), float(pitch[0][i])) for i in range(len(d[0])) if mask_n[0][i] and there[0][i]]


def main(d):
    out = os.path.join(d, 'melody-game.json')
    if os.path.exists(out):
        print(open(out).read())
        return
    from scipy.signal import resample_poly
    y = resample_poly(np.load(os.path.join(d, 'vocals.npy')).astype(np.float32), 441, 160).astype(np.float32)
    y *= 0.7 / max(1e-3, float(np.percentile(np.abs(y), 99.9)))
    net = load()
    notes = [[round(a / SR + s, 3), round(a / SR + e, 3), round(m, 2)] for a, b in pieces(y) for s, e, m in hear(net, y[a:b])]
    res = json.dumps({'notes': notes})
    with open(out, 'w') as f:
        f.write(res)
    print(res)


if __name__ == '__main__':
    main(sys.argv[1])
