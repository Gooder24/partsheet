#!/bin/sh
# Inštalácia služby spevnik-audio na asuse. Spúšťa sa z ~/spevnik-audio (kópia tohto priečinka).
set -e
cd "$(dirname "$0")"
[ -d venv ] || python3 -m venv venv
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q torch torchaudio --index-url https://download.pytorch.org/whl/cpu
venv/bin/pip install -q -r requirements.txt
# Noty (melody.py): Basic Pitch ešte nejde na Pythone 3.13, má vlastný venv na 3.11 (uv) a ONNX model
[ -d venv-notes ] || uv venv -q -p 3.11 venv-notes
uv pip install -q -p venv-notes/bin/python basic-pitch==0.4.0 onnxruntime==1.32.0 soundfile==0.14.0
# BTC chord model (MIT), pripnutý commit; np.float zmizol v NumPy 1.24
if [ ! -d btc ]; then
  git clone -q https://github.com/jayg996/BTC-ISMIR19.git btc
  git -C btc checkout -q 2682317be668032e6e4b269ded36adaa2ad57df0
fi
sed -i -E 's/np\.float([^0-9_a-z]|$)/float\1/g' btc/utils/chords.py btc/utils/transformer_modules.py
sudo install -m 644 spevnik-audio.service /etc/systemd/system/spevnik-audio.service
sudo systemctl daemon-reload
sudo systemctl enable --now spevnik-audio
