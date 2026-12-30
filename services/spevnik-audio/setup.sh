#!/bin/sh
# Inštalácia služby spevnik-audio na asuse. Spúšťa sa z ~/spevnik-audio (kópia tohto priečinka).
set -e
cd "$(dirname "$0")"
[ -d venv ] || python3 -m venv venv
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q torch torchaudio --index-url https://download.pytorch.org/whl/cpu
venv/bin/pip install -q -r requirements.txt
# Noty (melody.py): GAME (openvpi, kód MIT, váhy CC BY-NC-SA 4.0), sieť na prepis spevu v ONNX, vo vlastnom malom venv
[ -d venv-notes ] || uv venv -q -p 3.11 venv-notes
uv pip install -q -p venv-notes/bin/python onnxruntime==1.32.0 numpy==1.26.4 scipy==1.17.1
if [ ! -d models/game/GAME-1.0.3-medium-onnx ]; then
  mkdir -p models/game
  curl -sSfL -o /tmp/game.zip https://github.com/openvpi/GAME/releases/download/v1.0.3/GAME-1.0.3-medium-onnx.zip
  unzip -q -d models/game /tmp/game.zip
  rm /tmp/game.zip
fi
# BTC chord model (MIT), pripnutý commit; np.float zmizol v NumPy 1.24
if [ ! -d btc ]; then
  git clone -q https://github.com/jayg996/BTC-ISMIR19.git btc
  git -C btc checkout -q 2682317be668032e6e4b269ded36adaa2ad57df0
fi
sed -i -E 's/np\.float([^0-9_a-z]|$)/float\1/g' btc/utils/chords.py btc/utils/transformer_modules.py
sudo install -m 644 spevnik-audio.service /etc/systemd/system/spevnik-audio.service
sudo systemctl daemon-reload
sudo systemctl enable --now spevnik-audio
