"""Fotka spevníka -> text piesní s akordmi v texte ([G]slovo), piesne oddelené ---, pre import Partsheetu.

Skúška 19. 12. 2026 na 11 fotkách z mobilu (12 strán, 351 akordov): Claude Opus 5.5 s najnižším úsilím prečítal
všetky akordy na správnom mieste a všetky slová; Sonnet 5.5 98,6 %, Haiku 5.5 66 %, GPT-6 Luna 32 % akordov.
"""
import json, os, threading, time

import claude

MODEL = os.environ.get('SPEVNIK_FOTKA_MODEL', 'claude-opus-5-5')
DAY_LIMIT = int(os.environ.get('SPEVNIK_FOTKY_DENNE', '150'))   # spolu pre všetkých: jedna fotka je asi 8 centov limitu
MAX_BYTES = 7 * 2**20
USED = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', 'fotky-dnes.json')

PROMPT = """\
Na fotke je spevník: jedna strana alebo otvorená dvojstrana. Prepíš z nej piesne presne tak, ako sú vytlačené. Vráť len text v tomto tvare, nič iné, bez ``` okolo:

# Názov
Autor: mená pod názvom (len keď tam sú)
Capo N (len keď ho strana uvádza pri tejto piesni)

[G]Text piesne s akordmi v hranatých zátvorkách [C]priamo pred písmenom, nad ktorým akord stojí.

Viac piesní oddeľ riadkom ---. Čítaj najprv celú ľavú stranu, potom pravú; na strane s dvoma stĺpcami najprv ľavý stĺpec, potom pravý. Pieseň, ktorá pokračuje v ďalšom stĺpci alebo na druhej strane, prepíš ako jednu.

Ako čítať akordy:
- Akord stojí nad riadkom textu. Strana môže byť na fotke naklonená alebo prehnutá: riadok akordov sa kloní rovnako ako text pod ním, preto každý akord priraď k písmenu kolmo pod ním v smere riadku, nie vodorovne cez fotku.
- Prejdi každý riadok textu zvlášť a prepíš všetky akordy nad ním, aj v refréne a v ďalších slohách. Riadok bez vytlačených akordov nechaj bez akordov, žiadne nedopĺňaj ani neodvodzuj.
- Zachovaj presne vytlačený akord: malé písmeno je mol (a → Am, d → Dm, e → Em, g → Gm, h → Hm, fis alebo f# → F#m, cis → C#m), veľké je dur. Emi → Em. Fis → F#, Cis → C#, Gis → G#, Dis → D#, Es → Eb, As → Ab, B → Bb, H ostáva H. Prípony nechaj (Fmaj7, G7, Dsus4, G/H; lomku s basom G/Fis → G/F#).
- Akordy bez textu (predohra, medzihra, dohra) píš na vlastný riadok v zátvorkách: [C] [Fmaj7] [G]. Slovo, ktoré pri nich stojí, nechaj pred nimi (Predohra: [C] [G]). Opakovanie nechaj ako /: :/ a počet (2x).

Text:
- Riadky, slohy a prázdne riadky medzi slohami nechaj ako na strane. Refrén (na strane býva tučne alebo označený R, Ref, ®) začni „R: “ na začiatku jeho prvého riadku; slohy očísluj len vtedy, keď ich čísluje strana.
- Diakritiku a interpunkciu prepíš presne. Slovo odrezané, v ohybe alebo pod prstom doplň podľa zmyslu a označ [slovo?].
- Čísla strán, tóninu, obrázky, noty a poznámky, ktoré nie sú súčasť piesne, vynechaj. Zo strany, z ktorej na okraji vytŕča len kúsok, neber nič.
- Pieseň, ktorá sa na fotke len dokončuje a nemá na nej názov, začni „# (pokračovanie)“.
- Keď na fotke nie je žiadna pieseň s textom, vráť len: ŽIADNA PIESEŇ"""

_slots = threading.Semaphore(3)
_lock = threading.Lock()


class Limit(Exception):
    pass


def media_of(data):
    if data[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'image/webp'
    return None


def _count():
    """Zaráta jednu fotku do dnešného počtu; nad limit vyhodí Limit."""
    day = time.strftime('%Y-%m-%d')
    with _lock:
        try:
            u = json.load(open(USED))
        except (OSError, ValueError):
            u = {}
        n = u.get('n', 0) if u.get('day') == day else 0
        if n >= DAY_LIMIT:
            raise Limit(f'Dnes sa už prečítalo {n} fotiek, viac sa dá zajtra.')
        os.makedirs(os.path.dirname(USED), exist_ok=True)
        json.dump({'day': day, 'n': n + 1}, open(USED, 'w'))


def read(data):
    media = media_of(data)
    if not media:
        raise ValueError('Fotka má byť JPEG, PNG alebo WebP.')
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError(f'Fotka môže mať najviac {MAX_BYTES // 2**20} MB.')
    _count()
    with _slots:
        text, _ = claude.ask(MODEL, 'Si presný prepisovač spevníkov.', PROMPT, effort='low', image=data, media=media, timeout=180)
    text = text.strip()
    return '' if text.startswith('ŽIADNA PIESEŇ') else text
