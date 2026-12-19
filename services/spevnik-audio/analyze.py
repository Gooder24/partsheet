#!/usr/bin/env python3
"""Nahrávka -> akordy + text s časmi pre import spevníka (beží na asuse).

Vstup: odkaz na chordify.net/chords/... alebo YouTube, alebo nahraný súbor (store_upload). Chordify pieseň je vždy YouTube video,
takže ho nájdeme a analyzujeme to isté audio:
  1. yt-dlp stiahne zvuk,
  2. demucs (htdemucs) oddelí spev od sprievodu,
  3. BTC (Park et al., ISMIR 2019) odhadne akordy zo sprievodu, dekódujú sa po dobách (librosa beat),
  4. faster-whisper prepíše spev so slovnými časmi,
  5. akordy sa priradia k slovám -> ChordPro riadky ([G]text).
Každý krok sa ukladá do cache/<video_id>/, takže ladenie neskorších krokov nič neprepočítava.
Úpravu textu a štruktúru piesne robí refine.py (Claude), tento súbor je čisto zvukový.
"""
import json, os, re, shutil, sys, unicodedata

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('SPEVNIK_AUDIO_CACHE', os.path.join(HERE, 'cache'))
BTC_DIR = os.environ.get('SPEVNIK_BTC_DIR', os.path.join(HERE, 'btc'))
WHISPER_MODEL = os.environ.get('SPEVNIK_WHISPER_MODEL', 'deepdml/faster-whisper-large-v3-turbo-ct2')
WHISPER_DIR = os.environ.get('SPEVNIK_WHISPER_DIR', os.path.expanduser('~/diktovanie/models'))
NODE_PATH = os.environ.get('PATH', '') + os.pathsep + os.path.expanduser('~/.local/bin')
THREADS = int(os.environ.get('SPEVNIK_AUDIO_THREADS', '8'))

NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def log(msg):
    sys.stderr.write(msg + '\n')
    sys.stderr.flush()


def fold(s):
    s = unicodedata.normalize('NFKD', s.lower())
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


# ---------------------------------------------------------------------------
# 1. Zdroj: Chordify slug / YouTube URL -> video
# ---------------------------------------------------------------------------

def _yt(opts=None):
    import yt_dlp
    # YouTube bez spustenia svojho JavaScriptu dáva 403; yt-dlp[default] na to má skripty, node je na asuse
    base = {'quiet': True, 'no_warnings': True, 'noprogress': True, 'js_runtimes': {'node': {'path': shutil.which('node', path=NODE_PATH)}}}
    base.update(opts or {})
    return yt_dlp.YoutubeDL(base)


def youtube_id(url):
    m = re.search(r'(?:v=|youtu\.be/|/shorts/|/embed/)([\w-]{11})', url)
    return m.group(1) if m else None


AUDIO_EXT = ('mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm', 'mp4', 'amr', '3gp')


def store_upload(data, name):
    """Nahraný zvuk -> cache/upload-<hash>/audio.<ext>; vráti 'upload:<id>' pre resolve().
    Rovnaký súbor nahraný znova trafí tú istú cache, takže je hotový hneď."""
    import hashlib
    ext = os.path.splitext(name)[1].lstrip('.').lower()
    if ext not in AUDIO_EXT:
        raise ValueError('Podporované zvukové súbory: ' + ', '.join(AUDIO_EXT) + '.')
    uid = 'upload-' + hashlib.sha256(data).hexdigest()[:16]
    d = os.path.join(CACHE, uid)
    os.makedirs(d, exist_ok=True)
    if not any(f.startswith('audio.') for f in os.listdir(d)):
        open(os.path.join(d, 'audio.' + ext), 'wb').write(data)
    json.dump({'name': os.path.basename(name)}, open(os.path.join(d, 'upload.json'), 'w'), ensure_ascii=False)
    return 'upload:' + uid


def resolve(url):
    """Vráti {id, title, channel, duration, description, webpage_url, source_url}."""
    if url.startswith('upload:'):
        uid = url[len('upload:'):]
        name = json.load(open(os.path.join(CACHE, uid, 'upload.json')))['name']
        return {'id': uid, 'title': '', 'channel': '', 'duration': 0,
                'description': f'Nahrávka nahraná do importu ako súbor „{name}“ (napr. hlasová správa), nie z YouTube.',
                'webpage_url': '', 'source_url': ''}
    vid = youtube_id(url)
    if vid is None:
        m = re.search(r'chordify\.net/chords/([^/?#]+)', url)
        if not m:
            raise ValueError('Podporované sú odkazy chordify.net/chords/... a YouTube.')
        vid = chordify_to_youtube(m.group(1))
    with _yt() as y:
        info = y.extract_info('https://www.youtube.com/watch?v=' + vid, download=False)
    return {
        'id': info['id'],
        'title': info.get('title') or '',
        'channel': info.get('channel') or info.get('uploader') or '',
        'duration': info.get('duration') or 0,
        'description': (info.get('description') or '')[:3000],
        'webpage_url': 'https://www.youtube.com/watch?v=' + info['id'],
        'source_url': url,
    }


def chordify_to_youtube(slug):
    """Chordify slug -> YouTube id; nájdené dvojice sa pamätajú (YouTube vyhľadávanie nie je stále rovnaké)."""
    path = os.path.join(CACHE, 'chordify.json')
    known = json.load(open(path)) if os.path.exists(path) else {}
    if slug not in known:
        known[slug] = search_chordify_video(slug)
        os.makedirs(CACHE, exist_ok=True)
        json.dump(known, open(path, 'w'), indent=1)
    return known[slug]


def search_chordify_video(slug):
    """Chordify slug je '<kanál>-<názov>' alebo '<názov>-<kanál>' YouTube videa (bez diakritiky)."""
    words = slug.replace('-', ' ').strip()
    target = fold(words)
    t = words.split()
    # dlhé slugy (hostia, "live acoustic album") YouTube nenájde celé, skúšame aj kratšie
    queries = list(dict.fromkeys([words, ' '.join(t[:6]), ' '.join(t[:4]), ' '.join(t[:2]),
                                  ' '.join(t[1:] + t[:1])]))
    best, best_score = None, 0.0
    tt = set(target.split())
    for q in queries:
        if not q.strip():
            continue
        with _yt({'extract_flat': True}) as y:
            res = y.extract_info('ytsearch10:' + q, download=False)
        for e in res.get('entries') or []:
            title, ch = e.get('title') or '', e.get('channel') or e.get('uploader') or ''
            for cand in (f'{ch} {title}', f'{title} {ch}'):
                f = fold(cand)
                if f == target:
                    return e['id']
                ct = set(f.split())
                score = len(tt & ct) / max(len(tt | ct), 1)
                if score > best_score:
                    best, best_score = e['id'], score
        if best_score >= 0.8:
            break
    if best_score < 0.8:
        # YouTube bez diakritiky často nenájde nič ("rods zalm 128" vs "Rods Žalm 128")
        for q in diacritic_queries(words):
            with _yt({'extract_flat': True}) as y:
                res = y.extract_info('ytsearch10:' + q, download=False)
            for e in res.get('entries') or []:
                title, ch = e.get('title') or '', e.get('channel') or e.get('uploader') or ''
                for cand in (f'{ch} {title}', f'{title} {ch}'):
                    ct = set(fold(cand).split())
                    score = len(tt & ct) / max(len(tt | ct), 1)
                    if score > best_score:
                        best, best_score = e['id'], score
            if best_score >= 0.8:
                break
    if best is None or best_score < 0.6:
        raise ValueError(f'YouTube video pre Chordify "{slug}" sa nenašlo.')
    return best


def diacritic_queries(words):
    """Claude Haiku vráti 1-3 vyhľadávacie dopyty s doplnenou slovenskou/českou diakritikou."""
    import subprocess
    system = ('Dostaneš interpreta a názov piesne bez diakritiky. Vráť 3 rôzne odhady s doplnenou slovenskou '
              'alebo českou diakritikou, najpravdepodobnejší prvý. Každý na samostatný riadok, bez úvodzoviek, '
              'bez vysvetlení. Príklad vstupu: kristina vlasy. Príklad výstupu:\nKristína Vlasy\nKristina Vlasy\n'
              'Kristína Vlásy')
    try:
        r = subprocess.run(['claude', '-p', '--model', 'claude-haiku-5-5', '--tools', '', '--effort', 'low',
                            '--no-session-persistence', '--system-prompt', system, words],
                           capture_output=True, text=True, timeout=60)
        lines = [l.strip().strip('"') for l in r.stdout.splitlines() if l.strip()]
        lines = [l for l in lines if len(l) <= len(words) + 20][:3]
        # meno kapely Haiku rád "poslovenčí" (Rods -> Rodš): skús aj s pôvodným prvým slovom
        first = words.split()[0]
        out = []
        for l in lines:
            out += [first + ' ' + ' '.join(l.split()[1:]), l]
        return list(dict.fromkeys(out))[:6]
    except Exception:
        return []


def download(vid, d):
    for f in os.listdir(d):
        if f.startswith('audio.'):
            return os.path.join(d, f)
    opts = {'format': 'bestaudio[ext=m4a]/bestaudio', 'outtmpl': os.path.join(d, 'audio.%(ext)s')}
    with _yt(opts) as y:
        y.download(['https://www.youtube.com/watch?v=' + vid])
    return download(vid, d)


def decode(path, sr, stereo):
    import av
    c = av.open(path)
    res = av.AudioResampler(format='fltp', layout='stereo' if stereo else 'mono', rate=sr)
    chunks = []
    for frame in c.decode(c.streams.audio[0]):
        chunks += [f.to_ndarray() for f in res.resample(frame)]
    chunks += [f.to_ndarray() for f in res.resample(None)]
    c.close()
    a = np.concatenate(chunks, axis=1).astype(np.float32)
    return a if stereo else a[0]


# ---------------------------------------------------------------------------
# 2. Oddelenie spevu (demucs)
# ---------------------------------------------------------------------------

def separate(audio_path, d):
    vp, ap = os.path.join(d, 'vocals.npy'), os.path.join(d, 'accomp.npy')
    if os.path.exists(vp) and os.path.exists(ap):
        return np.load(vp), np.load(ap)
    import torch
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    torch.set_num_threads(THREADS)
    model = get_model('htdemucs')
    model.eval()
    mix = decode(audio_path, model.samplerate, stereo=True)
    wav = torch.from_numpy(mix)
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    with torch.no_grad():
        src = apply_model(model, ((wav - mean) / std)[None], device='cpu', shifts=1, split=True,
                          overlap=0.25, progress=False)[0]
    src = src * std + mean
    vocals = src[model.sources.index('vocals')].mean(0).numpy()
    accomp = (wav.mean(0) - torch.from_numpy(vocals)).numpy()
    # 16 kHz stačí whisperu aj akordom (BTC si prevzorkuje na 22,05 kHz)
    import librosa
    vocals = librosa.resample(vocals, orig_sr=model.samplerate, target_sr=16000)
    accomp = librosa.resample(accomp, orig_sr=model.samplerate, target_sr=22050)
    np.save(vp, vocals.astype(np.float32))
    np.save(ap, accomp.astype(np.float32))
    return vocals, accomp


# ---------------------------------------------------------------------------
# 3. Akordy (BTC large vocabulary) dekódované po dobách
# ---------------------------------------------------------------------------

QUALITIES = ['min', 'maj', 'dim', 'aug', 'min6', 'maj6', 'min7', 'minmaj7', 'maj7', '7', 'dim7',
             'hdim7', 'sus2', 'sus4']
# spevníková zjednodušená sada: kvalita BTC -> kvalita v spevníku
FAMILY = {'maj': '', 'maj6': '', 'maj7': '', 'aug': '', 'min': 'm', 'min6': 'm', 'min7': 'm',
          'minmaj7': 'm', '7': '7', 'sus4': 'sus4', 'sus2': 'sus2', 'dim': 'dim', 'dim7': 'dim',
          'hdim7': 'm'}
FAMILIES = ['', 'm', '7', 'sus4', 'sus2', 'dim']
# a priori váha (menej ozdôb, nech je spevník čitateľný)
FAMILY_PRIOR = {'': 1.0, 'm': 1.0, '7': 0.45, 'sus4': 0.35, 'sus2': 0.3, 'dim': 0.2}


def btc_frame_probs(accomp):
    """-> (probs [T,170], sekundy na snímku)."""
    import torch, librosa
    sys.path.insert(0, BTC_DIR)
    from btc_model import BTC_model
    from utils.hparams import HParams
    torch.set_num_threads(THREADS)
    import yaml
    config = HParams(**yaml.safe_load(open(os.path.join(BTC_DIR, 'run_config.yaml'))))
    config.feature['large_voca'] = True
    config.model['num_chords'] = 170
    model = BTC_model(config=config.model)
    ck = torch.load(os.path.join(BTC_DIR, 'test', 'btc_model_large_voca.pt'), map_location='cpu',
                    weights_only=False)
    model.load_state_dict(ck['model'])
    model.eval()
    sr, hop = config.mp3['song_hz'], config.feature['hop_length']
    step = int(sr * config.mp3['inst_len'])
    feats = []
    for i in range(0, len(accomp), step):
        seg = accomp[i:i + step]
        if len(seg) < hop * 2:
            break
        feats.append(librosa.cqt(seg, sr=sr, n_bins=config.feature['n_bins'],
                                 bins_per_octave=config.feature['bins_per_octave'], hop_length=hop))
    feat = np.log(np.abs(np.concatenate(feats, axis=1)) + 1e-6).T
    feat = (feat - ck['mean']) / ck['std']
    n = config.model['timestep']
    pad = (-len(feat)) % n
    feat = np.pad(feat, ((0, pad), (0, 0)))
    probs = []
    with torch.no_grad():
        x = torch.tensor(feat, dtype=torch.float32)[None]
        for t in range(len(feat) // n):
            h, _ = model.self_attn_layers(x[:, t * n:(t + 1) * n])
            probs.append(torch.softmax(model.output_layer.output_projection(h), -1)[0].numpy())
    probs = np.concatenate(probs)[:len(feat) - pad]
    return probs, config.mp3['inst_len'] / n


def family_probs(probs):
    """170 tried -> 12 koreňov x 6 rodín + N (posledný stĺpec)."""
    out = np.zeros((len(probs), 12 * len(FAMILIES) + 1), dtype=np.float32)
    for i in range(168):
        root, q = divmod(i, 14)
        out[:, root * len(FAMILIES) + FAMILIES.index(FAMILY[QUALITIES[q]])] += probs[:, i]
    out[:, -1] = probs[:, 169] + probs[:, 168]
    return out


def label_name(j):
    if j == 12 * len(FAMILIES):
        return 'N'
    root, f = divmod(j, len(FAMILIES))
    return NOTES[root] + FAMILIES[f]


MAJOR = [0, 2, 4, 5, 7, 9, 11]


def diatonic(key_root):
    """Akordy durovej tóniny (a jej paralelnej molovej): I ii iii IV V vi + V7, sus na I/IV/V."""
    ok = {}
    for deg, fam in zip(MAJOR[:6], ['', 'm', 'm', '', '', 'm']):
        ok[((key_root + deg) % 12, fam)] = 1.0
    for deg in (0, 5, 7):
        for fam in ('sus4', 'sus2'):
            ok[((key_root + deg) % 12, fam)] = 1.0
    ok[((key_root + 7) % 12, '7')] = 1.0
    ok[((key_root + 2) % 12, '')] = 0.6   # II (V/V) je v chvále bežná
    ok[((key_root + 10) % 12, '')] = 0.6  # bVII
    ok[((key_root + 4) % 12, '')] = 0.5   # III (V/vi)
    ok[((key_root + 11) % 12, 'dim')] = 0.8
    return ok


def estimate_key(fp):
    mass = fp[:, :-1].sum(0)
    best, best_s = 0, -1
    for k in range(12):
        dia = diatonic(k)
        s = sum(mass[r * len(FAMILIES) + FAMILIES.index(f)] * w for (r, f), w in dia.items())
        if s > best_s:
            best, best_s = k, s
    return best


def beats_of(accomp, sr=22050):
    import librosa
    tempo, beats = librosa.beat.beat_track(y=accomp, sr=sr, hop_length=512, units='time', trim=False)
    tempo = float(np.atleast_1d(tempo)[0])
    beats = np.asarray(beats, dtype=float)
    dur = len(accomp) / sr
    if len(beats) < 8:  # bez pulzu (spontánne, ambient): pevná mriežka 0,6 s
        beats = np.arange(0, dur, 0.6)
    # doplň mriežku pred prvou a za poslednou dobou
    step = float(np.median(np.diff(beats)))
    head = np.arange(beats[0] - step, 0, -step)[::-1]
    tail = np.arange(beats[-1] + step, dur, step)
    return np.concatenate([head, beats, tail]), tempo


def decode_chords(fp, spf, beats, key):
    """Viterbi po dobách: emisia = súčet log-pravdepodobností snímok doby, prechod = penalizácia zmeny."""
    L = fp.shape[1]
    dia = diatonic(key)
    prior = np.full(L, 0.25, dtype=np.float64)
    for j in range(L - 1):
        root, f = divmod(j, len(FAMILIES))
        prior[j] = FAMILY_PRIOR[FAMILIES[f]] * dia.get((root, FAMILIES[f]), 0.25)
    prior[-1] = 0.5
    logprior = np.log(prior)
    frames = np.arange(len(fp)) * spf
    edges = np.searchsorted(frames, beats)
    E = []
    for a, b in zip(edges[:-1], np.append(edges[1:-1], len(fp))):
        seg = fp[a:max(b, a + 1)]
        E.append(np.log(seg + 1e-4).mean(0) * 2.5 + logprior)
    E = np.array(E)
    change = np.log(0.04)
    n = len(E)
    score = E[0].copy()
    back = np.zeros((n, L), dtype=np.int32)
    for t in range(1, n):
        best_prev = int(score.argmax())
        stay = score
        move = score[best_prev] + change
        back[t] = np.where(stay >= move, np.arange(L), best_prev)
        score = np.maximum(stay, move) + E[t]
    path = [int(score.argmax())]
    for t in range(n - 1, 0, -1):
        path.append(int(back[t][path[-1]]))
    path = path[::-1]
    segs = []
    for i, j in enumerate(path):
        t0 = float(beats[i])
        t1 = float(beats[i + 1]) if i + 1 < len(beats) else t0 + 0.5
        if segs and segs[-1][2] == j:
            segs[-1][1] = t1
        else:
            segs.append([t0, t1, j])
    return [(a, b, label_name(j)) for a, b, j in segs]


def harmony_source(vocals, accomp):
    """-> (zvuk, z ktorého sa počúvajú akordy, a cappella?). Keď je sprievod skoro tichý,
    nesú harmóniu hlasy, tak sa berie celý mix."""
    rms = lambda x: float(np.sqrt(np.mean(x ** 2))) if len(x) else 0.0
    if rms(accomp) >= 0.02 * rms(vocals):
        return accomp, False
    import librosa
    v = librosa.resample(vocals, orig_sr=16000, target_sr=22050)
    n = min(len(v), len(accomp))
    return (v[:n] + accomp[:n]).astype(np.float32), True


def chords(accomp, a_cappella, d):
    p = os.path.join(d, 'chords.json')
    if os.path.exists(p):
        return json.load(open(p))
    probs, spf = btc_frame_probs(accomp)
    fp = family_probs(probs)
    if a_cappella:  # BTC pozná harmóniu len z nástrojov, pri hlasoch by skoro všade dal N
        fp[:, -1] = 1e-6
        fp /= fp.sum(1, keepdims=True)
    beats, tempo = beats_of(accomp)
    key = estimate_key(fp)
    segs = decode_chords(fp, spf, beats, key)
    out = {'key': NOTES[key], 'tempo': tempo, 'beats': [round(b, 3) for b in beats],
           'chords': [[round(a, 3), round(b, 3), c] for a, b, c in segs]}
    json.dump(out, open(p, 'w'))
    return out


# ---------------------------------------------------------------------------
# 4. Text (faster-whisper, slovné časy)
# ---------------------------------------------------------------------------

HALLUCINATION = re.compile(r'titulk|ďakujem za pozornosť|ďakujem za pozretie|odber|subscribe|amara|www\.|'
                           r'\.sk\b|\.cz\b|hudba\b.*\bhudba', re.I)
# krátke frázy, ktoré whisper vymýšľa v tichu alebo v hudbe
HALLUCINATION_SHORT = re.compile(r'^\W*(ďakujem|ďakujeme|zdravím|zdravíšte|dobrý deň|ahoj|amen)\W*$', re.I)


def language_of(model, vocals):
    """Jazyk spevu: pravdepodobnosti z viacerých 30 s kusov. Whisper si blízke jazyky mýli (slovenčinu s poľštinou či
    slovinčinou), preto vyberá len z tých, v ktorých sa u nás spieva."""
    sung = ('sk', 'cs', 'en', 'pl', 'hu', 'de', 'it', 'es', 'fr', 'la', 'uk', 'he')
    sr = 16000
    step, total = 30 * sr, dict.fromkeys(sung, 0.0)
    loud = sorted(range(0, max(1, len(vocals) - step // 2), step),
                  key=lambda i: -float(np.sqrt(np.mean(vocals[i:i + step] ** 2))))[:4]
    for i in loud:
        _, _, probs = model.detect_language(vocals[i:i + step])
        for lang, pr in probs:
            if lang in total:
                total[lang] += pr
    return max(total, key=total.get)


def words(vocals, d, prompt=''):
    """-> (slová s časmi, jazyk)"""
    p = os.path.join(d, 'slova.json')
    if os.path.exists(p):
        r = json.load(open(p))
        return r['words'], r['lang']
    from faster_whisper import WhisperModel
    m = WhisperModel(WHISPER_MODEL, device='cpu', compute_type='int8', cpu_threads=THREADS,
                     download_root=WHISPER_DIR)
    lang = language_of(m, vocals)
    segs, _ = m.transcribe(vocals, language=lang, word_timestamps=True, beam_size=5, temperature=0,
                           condition_on_previous_text=False, vad_filter=True,
                           vad_parameters={'threshold': 0.25, 'min_silence_duration_ms': 1000,
                                           'speech_pad_ms': 300},
                           initial_prompt=prompt or None)
    out = []
    for s in segs:
        n = len(s.text.split())
        if HALLUCINATION.search(s.text) or HALLUCINATION_SHORT.match(s.text.strip()) \
                or (s.no_speech_prob > 0.6 and s.avg_logprob < -0.8) or (n <= 2 and s.avg_logprob < -0.9):
            continue
        for w in s.words or []:
            t = w.word.strip()
            if t:
                out.append([round(w.start, 3), round(w.end, 3), t, round(w.probability, 3)])
    json.dump({'lang': lang, 'words': out}, open(p, 'w'), ensure_ascii=False)
    return out, lang


# ---------------------------------------------------------------------------
# 5. Spojenie: slová -> riadky, akordy -> pozície v riadkoch (ChordPro)
# ---------------------------------------------------------------------------

def lines_of(ws, beat):
    """Slová do riadkov podľa páuz a interpunkcie; dlhá pauza = nová sloha (prázdny riadok)."""
    lines, cur = [], []
    for w in ws:
        if cur:
            gap = w[0] - cur[-1][1]
            prev = cur[-1][2]
            n = len(cur)
            brk = gap >= max(0.55, 0.9 * beat) \
                or (prev[-1] in '.?!' and n >= 2) \
                or (prev[-1] in ',;' and n >= 4 and gap >= 0.15) \
                or (n >= 9 and gap >= 0.12) or n >= 13 \
                or (w[2][:1].isupper() and n >= 3 and gap >= 0.25)  # whisper začína vetu veľkým
            if brk:
                lines.append({'words': cur, 'stanza_gap': gap >= max(3.0, 6 * beat)})
                cur = []
        cur.append(w)
    if cur:
        lines.append({'words': cur, 'stanza_gap': False})
    return lines


VOWELS = set('aáäeéiíoóôuúyýAÁÄEÉIÍOÓÔUÚYÝ')
AFTER = 1000


def syllable_starts(word):
    """Začiatky slabík (zjednodušene: spoluhláska pred samohláskou otvára slabiku). Je-žiš -> [0, 2]."""
    nuclei, i = [], 0
    while i < len(word):
        if word[i] in VOWELS:
            nuclei.append(i)
            while i < len(word) and word[i] in VOWELS:
                i += 1
        else:
            i += 1
    starts = [0]
    for n in nuclei[1:]:
        b = n - 1 if word[n - 1].isalpha() and word[n - 1] not in VOWELS else n
        if b > starts[-1]:
            starts.append(b)
    return starts


def chord_cycle(names):
    """Opakujúci sa sled akordov (inštrumentálna časť) -> jeden cyklus."""
    n = len(names)
    for p in range(1, n // 2 + 1):
        miss = sum(1 for i in range(n) if names[i] != names[i % p])
        if miss <= n // 6:
            return names[:p]
    return names[:8]


def deflicker(segs, beat):
    """A-B-A, kde B trvá menej než 1,5 doby, je šum detekcie: zlúč na A."""
    segs = [list(x) for x in segs]
    changed = True
    while changed:
        changed = False
        for i in range(1, len(segs) - 1):
            a, b, c = segs[i]
            if b - a < 1.5 * beat and segs[i - 1][2] == segs[i + 1][2] != c:
                segs[i - 1][1] = segs[i + 1][1]
                del segs[i:i + 2]
                changed = True
                break
    return segs


def chordpro(ch, ws):
    beats = ch['beats']
    beat = float(np.median(np.diff(beats))) if len(beats) > 2 else 0.6
    ch = dict(ch, chords=deflicker(ch['chords'], beat))
    changes = [(a, c) for a, b, c in ch['chords'] if c != 'N']
    lines = lines_of(ws, beat)
    out = []
    ci = 0  # index prvej ešte nepoužitej zmeny akordu

    def take_until(t):
        nonlocal ci
        got = []
        while ci < len(changes) and changes[ci][0] < t:
            got.append(changes[ci])
            ci += 1
        return got

    prev_end = 0.0
    tol = min(0.3, 0.6 * beat)
    for li, ln in enumerate(lines):
        ws_ = ln['words']
        start, end = ws_[0][0], ws_[-1][1]
        before = take_until(start - tol)
        # zmeny v dlhej páuze pred riadkom = inštrumentálna časť (intro, medzihra)
        instr = [c for t, c in before if t < start - 4 * beat]
        lead = [(t, c) for t, c in before if t >= start - 4 * beat]
        names = [c for i, c in enumerate(instr) if i == 0 or c != instr[i - 1]]
        if len(set(names)) >= 2 and (start - prev_end) > 8 * beat:
            out.append(' '.join('[%s]' % c for c in chord_cycle(names)))
            out.append('')
        in_line = take_until(end)
        # akordy pri slovách: index slova -> {pozícia znaku: akord}; pozícia AFTER+n = za slovom
        marks = {}
        if lead:
            marks[0] = {0: lead[-1][1]}
        elif li == 0 or (start - prev_end) > 2 * beat:
            # začiatok slohy bez zmeny tesne pred ňou: zopakuj platný akord
            active = [c for a, b, c in ch['chords'] if a <= start + tol and c != 'N']
            if active:
                marks[0] = {0: active[-1]}
        for t, c in in_line:
            # posledné slovo, ktoré začalo do t + tol
            wi = 0
            for k, w in enumerate(ws_):
                if w[0] <= t + tol:
                    wi = k
            w = ws_[wi]
            starts = syllable_starts(w[2])
            pos = 0
            if t > w[0] + tol and w[1] - w[0] > 0.4:
                raw = (t - w[0]) / (w[1] - w[0]) * len(w[2])
                pos = min(starts, key=lambda s_: abs(s_ - raw))
            slot = marks.setdefault(wi, {})
            free = [s_ for s_ in starts if s_ >= pos and s_ not in slot]
            if free:
                slot[free[0]] = c
            else:  # viac zmien než slabík (držaný tón): akord za slovo
                slot[AFTER + sum(1 for k in slot if k >= AFTER)] = c
        # odstráň opakovanie toho istého akordu hneď za sebou
        parts = []
        last = None
        for k, w in enumerate(ws_):
            text = w[2]
            slot = marks.get(k, {})
            piece = ''
            pos = 0
            for o in sorted(slot):
                c = slot[o]
                if c == last:
                    continue
                last = c
                if o >= AFTER:
                    piece += text[pos:] + ' [%s]' % c
                    pos = len(text)
                else:
                    piece += text[pos:o] + '[%s]' % c
                    pos = o
            piece += text[pos:]
            parts.append(piece)
        out.append(' '.join(parts))
        if ln.get('stanza_gap'):
            out.append('')
        prev_end = end
    # dohra
    rest = take_until(1e9)
    names = [c for i, (t, c) in enumerate(rest) if i == 0 or c != rest[i - 1][1]]
    if len(set(names)) >= 2:
        out.append('')
        out.append(' '.join('[%s]' % c for c in chord_cycle(names)))
    return '\n'.join(out).strip() + '\n'


# ---------------------------------------------------------------------------

def weak(ws):
    """Upozornenie, keď sa whisper na spev nedá spoľahnúť; bežné piesne majú pod 8 % neistých slov."""
    if len(ws) < 15:
        return 'V nahrávke je málo zrozumiteľného spevu, text skontroluj alebo doplň.'
    if sum(1 for w in ws if w[3] < 0.5) > 0.15 * len(ws):
        return 'Spev je v nahrávke zle počuť, skontroluj celý text.'
    return ''


def analyze(url, progress=lambda step, label: None):
    info = resolve(url)
    d = os.path.join(CACHE, info['id'])
    os.makedirs(d, exist_ok=True)
    json.dump(info, open(os.path.join(d, 'info.json'), 'w'), ensure_ascii=False, indent=1)
    progress(1, 'Načítavam nahrávku' if info['id'].startswith('upload-') else 'Sťahujem zvuk z YouTube')
    audio = download(info['id'], d)
    progress(2, 'Oddeľujem spev od sprievodu')
    vocals, accomp = separate(audio, d)
    progress(3, 'Počúvam akordy')
    ch = chords(*harmony_source(vocals, accomp), d)
    progress(4, 'Prepisujem text')
    ws, lang = words(vocals, d, prompt=info['title'])
    info.update(lang=lang, key=ch['key'])
    cp = chordpro(ch, ws)
    open(os.path.join(d, 'draft.cho'), 'w').write(cp)
    return {'info': info, 'key': ch['key'], 'tempo': ch['tempo'], 'chordpro': cp,
            'weak': weak(ws), 'n_words': len(ws), 'n_chords': len(ch['chords'])}


if __name__ == '__main__':
    r = analyze(sys.argv[1], lambda s, l: log(f'[{s}] {l}'))
    print(r['chordpro'])
    log(json.dumps({k: v for k, v in r.items() if k != 'chordpro'}, ensure_ascii=False)[:600])
