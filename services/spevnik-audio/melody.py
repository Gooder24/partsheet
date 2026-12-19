#!/usr/bin/env python3
"""Melódia zo speva pre Noty v Partsheete: venv-notes/bin/python melody.py <cache/<id>>

Číta vocals.npy (spev oddelený demucsom, 16 kHz), Basic Pitch (Spotify, Apache 2.0, model ONNX) z neho
odhadne noty a na stdout vypíše JSON {"notes": [[začiatok s, koniec s, MIDI, sila 0-127], ...]}.
Výsledok sa uloží aj do melody.json vedľa, opakované volanie je okamžité.
Beží vo vlastnom venv-notes (Python 3.11): Basic Pitch zatiaľ nejde na Pythone 3.13 hlavného venv.
Jednohlasnú linku, rytmus a ABC z toho skladá Partsheet (packages/engine, melody.ts).
"""
import contextlib, json, os, sys, tempfile, warnings

warnings.filterwarnings('ignore')
os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '3')


def main(d):
    out = os.path.join(d, 'melody.json')
    if os.path.exists(out):
        print(open(out).read())
        return
    import numpy as np, soundfile as sf
    from basic_pitch import ICASSP_2022_MODEL_PATH
    from basic_pitch.inference import predict
    model = os.path.join(os.path.dirname(ICASSP_2022_MODEL_PATH), 'nmp.onnx')
    with tempfile.TemporaryDirectory() as t:
        wav = os.path.join(t, 'vocals.wav')
        sf.write(wav, np.load(os.path.join(d, 'vocals.npy')), 16000)
        with contextlib.redirect_stdout(sys.stderr):  # Basic Pitch hlási priebeh na stdout
            _, _, events = predict(wav, model)
    # spev: E2 až C6, kratšie ako 90 ms sú šum a spoluhlásky
    notes = sorted([round(float(s), 3), round(float(e), 3), int(p), int(round(float(v) * 127))]
                   for s, e, p, v, *_ in events if 40 <= p <= 84 and e - s >= 0.09)
    res = json.dumps({'notes': notes})
    open(out, 'w').write(res)
    print(res)


if __name__ == '__main__':
    main(sys.argv[1])
