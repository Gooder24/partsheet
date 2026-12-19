"""Jedno volanie Claude cez `claude -p` (prihlásenie na asuse), bez nastavení, nástrojov a MCP: inak ide s každou
otázkou vyše 100 000 tokenov navyše."""
import base64, json, subprocess, tempfile

BASE = ['claude', '-p', '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '']


def ask(model, system, text, effort=None, image=None, media='image/jpeg', timeout=300):
    """-> (odpoveď, usage). image sú bajty obrázka; chyba je RuntimeError."""
    content = [{'type': 'text', 'text': text}]
    if image is not None:
        content.insert(0, {'type': 'image', 'source': {'type': 'base64', 'media_type': media,
                                                       'data': base64.b64encode(image).decode()}})
    cmd = BASE + ['--model', model, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose']
    if system:
        cmd += ['--system-prompt', system]
    if effort:
        cmd += ['--effort', effort]
    msg = json.dumps({'type': 'user', 'message': {'role': 'user', 'content': content}}) + '\n'
    # prázdny priečinok: CLAUDE.md projektu ani domovského priečinka tu nemá čo robiť
    with tempfile.TemporaryDirectory() as cwd:
        r = subprocess.run(cmd, input=msg, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    res = {}
    for line in r.stdout.splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get('type') == 'result':
            res = e
    if r.returncode != 0 or res.get('is_error') or not res:
        raise RuntimeError(f"claude rc={r.returncode}: {str(res.get('result') or r.stderr)[:300]}")
    return res.get('result') or '', res.get('usage') or {}
