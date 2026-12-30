#!/usr/bin/env python3
"""Služba pre import spevníka: nahrávka (Chordify/YouTube odkaz) -> pieseň s akordmi.

Beží na asuse (systemd spevnik-audio.service), počúva len na Tailscale adrese.
  POST /jobs        {"url": "...", "melody": true?}  -> {"id": "..."}   zaradí do fronty; melody pridá noty spevu
                                                                        (result.melody: notes, beats, tempo, key, chords)
  POST /jobs?name=pesnicka.mp3[&melody=1]  (Content-Type: application/octet-stream, telo = zvuk) -> to isté zo súboru
  GET  /jobs/<id>                   -> {"state", "step", "total", "label", "position", "result"|"error"}
  POST /fotka        (telo = JPEG, PNG alebo WebP)  -> {"text": "..."} piesne z fotky spevníka, hneď v odpovedi
  GET  /health
  POST /v1/chat/completions         OpenAI-kompatibilný chat cez claude -p (AI tagy importu)
Úlohy idú po jednej (demucs a whisper berú celé CPU). Hotové výsledky sú v cache/<video_id>/,
takže opakovaný import tej istej piesne je okamžitý.
"""
import json, os, queue, subprocess, sys, threading, time, traceback, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import analyze, claude, fotka, refine

# This machine's Tailscale address by default (not written here: the repo is public).
HOST = os.environ.get('SPEVNIK_AUDIO_HOST') or (subprocess.run(['tailscale', 'ip', '-4'], capture_output=True, text=True).stdout.split() or ['127.0.0.1'])[0]
PORT = int(os.environ.get('SPEVNIK_AUDIO_PORT', '8767'))
TOTAL = 5
MAX_UPLOAD = 50 * 2**20

jobs = {}
order = []
q = queue.Queue()
lock = threading.Lock()


def log(msg):
    sys.stderr.write(time.strftime('%H:%M:%S ') + msg + '\n')
    sys.stderr.flush()


def run(job):
    def progress(step, label):
        with lock:
            job.update(step=step, label=label)
        log(f"{job['id'][:8]} [{step}/{TOTAL}] {label}")

    r = analyze.analyze(job['url'], progress)
    info = r['info']
    d = os.path.join(analyze.CACHE, info['id'])
    progress(5, 'Upravujem text a štruktúru')
    ref = refine.refine(info, r['chordpro'], d)
    melody = None
    if job.get('melody'):
        progress(6, 'Počúvam melódiu')
        melody = melody_of(d)
    return {
        'melody': melody,
        'title': ref['title'] or info['title'],
        'artist': ref['artist'] or info['channel'],
        'capo': ref['capo'],
        'spiritual': ref.get('spiritual'),
        'chordpro': ref['chordpro'],
        'note': ' '.join(n for n in (r['weak'], ref['note']) if n),
        'youtube_url': info['webpage_url'],
        'source_url': info['source_url'],
    }


def melody_of(d):
    """Noty spevu (melody.py v venv-notes) s dobami, akordmi a slovami, z ktorých Partsheet skladá ABC."""
    py = os.path.join(analyze.HERE, 'venv-notes', 'bin', 'python')
    out = subprocess.run([py, os.path.join(analyze.HERE, 'melody.py'), d], capture_output=True, text=True, timeout=900)
    if out.returncode != 0:
        raise RuntimeError('melódia: ' + out.stderr.strip()[-300:])
    ch = json.load(open(os.path.join(d, 'chords.json')))
    return {'notes': json.loads(out.stdout)['notes'], 'beats': ch['beats'], 'tempo': ch['tempo'],
            'key': ch['key'], 'chords': ch['chords'], 'words': json.load(open(os.path.join(d, 'slova.json')))['words']}


def worker():
    while True:
        job = q.get()
        with lock:
            job.update(state='running', started=time.time())
        try:
            res = run(job)
            with lock:
                job.update(state='done', result=res, label='Hotovo')
        except Exception as e:
            log(traceback.format_exc())
            with lock:
                job.update(state='error', error=f'{type(e).__name__}: {e}'[:500])
        finally:
            job['finished'] = time.time()
            q.task_done()


def prune():
    now = time.time()
    with lock:
        for jid in [j for j in order if jobs[j].get('finished', now) < now - 6 * 3600]:
            order.remove(jid)
            del jobs[jid]


class Handler(BaseHTTPRequestHandler):
    def send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            return self.send(200, {'ok': True, 'queued': q.qsize()})
        if self.path.startswith('/jobs/'):
            jid = self.path[len('/jobs/'):]
            with lock:
                job = jobs.get(jid)
                if not job:
                    return self.send(404, {'error': 'neznáma úloha'})
                waiting = [j for j in order if jobs[j]['state'] in ('queued', 'running')]
                pos = waiting.index(jid) if jid in waiting else 0
                out = {k: job.get(k) for k in ('id', 'state', 'step', 'label', 'result', 'error')}
            out.update(total=TOTAL + (1 if job.get('melody') else 0), position=pos)
            return self.send(200, out)
        self.send(404, {'error': 'not found'})

    def chat(self):
        """OpenAI-kompatibilné /v1/chat/completions cez claude -p (AI tagy importu bez OpenRouter kľúča)."""
        n = int(self.headers.get('Content-Length', '0'))
        req = json.loads(self.rfile.read(n) or b'{}')
        prompt = '\n\n'.join(m.get('content', '') for m in req.get('messages', []) if m.get('role') != 'system')
        system = '\n\n'.join(m.get('content', '') for m in req.get('messages', []) if m.get('role') == 'system')
        model = req.get('model') or 'claude-haiku-5-5'
        if not model.startswith('claude-'):
            model = 'claude-haiku-5-5'
        try:
            text, usage = claude.ask(model, system, prompt, timeout=90)
        except Exception as e:
            return self.send(502, {'error': {'message': f'{type(e).__name__}: {e}'[:300]}})
        self.send(200, {
            'model': model,
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': text},
                         'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': usage.get('input_tokens', 0),
                      'completion_tokens': usage.get('output_tokens', 0)},
        })

    def photo(self):
        n = int(self.headers.get('Content-Length', '0'))
        if not 0 < n <= fotka.MAX_BYTES:
            return self.send(413, {'error': f'fotka má mať 1 B až {fotka.MAX_BYTES // 2**20} MB'})
        t = time.time()
        try:
            text = fotka.read(self.rfile.read(n))
        except ValueError as e:
            return self.send(400, {'error': str(e)})
        except fotka.Limit as e:
            return self.send(429, {'error': str(e)})
        except Exception as e:
            log(traceback.format_exc())
            return self.send(502, {'error': f'{type(e).__name__}: {e}'[:300]})
        log(f'fotka {n // 1024} kB, {len(text)} znakov, {time.time() - t:.0f} s')
        self.send(200, {'text': text})

    def do_POST(self):
        if self.path == '/v1/chat/completions':
            return self.chat()
        if self.path == '/fotka':
            return self.photo()
        if urlsplit(self.path).path != '/jobs':
            return self.send(404, {'error': 'not found'})
        n = int(self.headers.get('Content-Length', '0'))
        if self.headers.get('Content-Type', '').split(';')[0].strip() == 'application/octet-stream':
            # nahraný zvukový súbor (napr. hlasovka); ?name= je jeho pôvodný názov
            if not 0 < n <= MAX_UPLOAD:
                return self.send(413, {'error': f'súbor má mať 1 B až {MAX_UPLOAD // 2**20} MB'})
            query = parse_qs(urlsplit(self.path).query)
            name = query.get('name', ['nahravka'])[0]
            melody = query.get('melody', ['0'])[0] == '1'
            try:
                url = analyze.store_upload(self.rfile.read(n), name)
            except ValueError as e:
                return self.send(400, {'error': str(e)})
        else:
            try:
                body = json.loads(self.rfile.read(n) or b'{}')
            except ValueError:
                return self.send(400, {'error': 'zlý JSON'})
            url, melody = str(body.get('url', '')).strip(), bool(body.get('melody'))
            if not url.startswith(('http://', 'https://')):
                return self.send(400, {'error': 'chýba url'})
        prune()
        job = {'id': uuid.uuid4().hex, 'url': url, 'melody': melody, 'state': 'queued', 'step': 0,
               'label': 'Čakám vo fronte', 'created': time.time()}
        with lock:
            jobs[job['id']] = job
            order.append(job['id'])
        q.put(job)
        log(f"{job['id'][:8]} queued {url}")
        self.send(202, {'id': job['id']})

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    threading.Thread(target=worker, daemon=True).start()
    log(f'spevnik-audio on {HOST}:{PORT}')
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
