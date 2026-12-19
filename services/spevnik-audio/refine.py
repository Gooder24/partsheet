#!/usr/bin/env python3
"""Surový ChordPro z analyze.py -> pieseň v štýle spevníka.

1. Claude (claude -p, Karchiho prihlásenie na asuse) opraví zle počuté slová, zlomí riadky, zapíše refrén raz,
   zjednotí akordy slôh a refrénov a nechá ich nad prvou slohou, ako ich píšu ľudia do spevníka.
2. Kontrola: text sa nesmie odkloniť od prepisu a akordy musia byť z neho, inak ostane návrh.
3. Capo: akordy sa posunú na najľahšie hmaty (capo 0-5), B/H po slovensky.
"""
import hashlib, json, os, re, unicodedata

import claude

MODEL = os.environ.get('SPEVNIK_REFINE_MODEL', 'claude-opus-5-5')
TIMEOUT = int(os.environ.get('SPEVNIK_REFINE_TIMEOUT', '300'))

PROMPT = """Dostaneš automatický prepis piesne z nahrávky v tvare ChordPro: text je zo speech-to-text (whisper) a má \
chyby, akordy [X] sú z automatickej detekcie a stoja pred slabikou, kde akord zaznie. Riadky sú zlomené podľa páuz \
v speve, prázdny riadok je dlhá pauza. Riadok iba s akordmi je inštrumentálna časť.

Urob z neho pieseň, akú by do spevníka napísal skúsený gitarista: krátku, presnú, hrateľnú na prvý pohľad.

Text
1. Píš v jazyku, v ktorom sa spieva (slovenčina, čeština, angličtina…), nikdy neprekladaj. Podľa názvu, popisu videa \
a textu zisti, či pieseň poznáš; známy text použi na opravu zle počutých slov, ale zapíš len to, čo sa v nahrávke spieva.
2. Zle počuté slovo oprav podľa zvuku, zmyslu a rýmu. Keď ani tak nevieš, čo sa spieva, napíš najlepší odhad ako \
[slovo?] (celé slovo, akord patrí pred zátvorku). Nevymýšľaj verše, ktoré v prepise nie sú, a nevynechaj spievanú slohu, ktorá má iný text.
3. Jeden celý verš na riadok (zvyčajne 5 až 10 slov, po rým): spoj roztrhané riadky, rozdeľ príliš dlhé. Slohy oddeľ prázdnym riadkom.
4. Veľké písmeno na začiatku vety, interpunkcia ako v spevníku, bez bodky na konci riadku. V duchovnej piesni zámená \
pre Boha veľkým (Ty, Teba, Tvoj, On), pre človeka malým; mená Boha veľkým (Pán, Ježiš, Duch Svätý).

Stavba
5. Refrén (časť, ktorá sa vracia s rovnakým textom) uveď riadkom "®:" nad slohou a napíš ho celý LEN prvý raz. Pri každom \
ďalšom výskyte napíš na jeho miesto iba riadok "®". Keď sa na konci líši len opakovaním alebo slovom, je to stále "®". \
Bridge uveď riadkom "B:", tiež len raz. Slohy neoznačuj ani nečísluj. Slohu, ktorá sa spieva znova celá, nepíš druhý raz.
6. Riadok alebo dvojicu riadkov spievanú hneď znova zapíš raz ako "/: text :/", pri troch a viac opakovaniach "/: text :/ 4x".
7. Inštrumentálne časti vynechaj, ak hrajú to isté čo sloha alebo refrén. Nechaj len predohru s vlastným sledom akordov, \
ako jeden riadok akordov na začiatku. Hovorené slovo a výkriky vynechaj.

Akordy
8. Detektor sa mýli pri krátkych akordoch, pri zmene na hranici slova a medzi dur, mol, 7 a sus. Slohy majú spravidla tú \
istú harmóniu, refrény tiež: porovnaj všetky výskyty toho istého miesta a zapíš akord, ktorý tam počuť najčastejšie a dáva \
v tónine zmysel. Náhodný krátky akord, ktorý je len v jednom výskyte, vynechaj.
9. Akordy píš nad prvú slohu, refrén a bridge, každý riadok ucelene, aby sa z neho dalo hrať. Nad ďalšie slohy s tou istou \
harmóniou akordy nepíš; napíš ich, len keď má sloha naozaj inú harmóniu. Keď sa časť piesne opakuje o tón vyššie alebo \
nižšie, zapíš ju v pôvodnej tónine.
10. Akord stojí tesne pred slabikou, na ktorej zaznie: [G]Ráno ťa chvá[C]lim. Používaj len názvy akordov, ktoré sú v prepise, \
nové nepridávaj. Ten istý akord dvakrát za sebou v riadku nepíš; riadok začni \
akordom, ktorý na ňom znie, okrem riadku, kde sa hneď na prvých slovách mení.

Názov a interpret: z názvu YouTube videa a kanála. Názov bez interpreta, hostí a prívlastkov ako "Live Acoustic Album", \
"(Spontaneous)", "Official Video", "Karaoke". Interpret v tvare, akým sa píše kapela (napr. RODS), hostia nie.

"duchovna": true, ak ide o duchovnú (kresťanskú) pieseň podľa textu, názvu, kanála alebo popisu videa.
"neiste": najviac 15 slov po slovensky, čo treba v tejto piesni skontrolovať, lebo prepis je tam nejasný (napr. "text 2. slohy", \
"akordy v refréne"), inak prázdny reťazec.

Odpovedz IBA jedným JSON objektom: {"title": "...", "artist": "...", "duchovna": true, "neiste": "...", "chordpro": "..."}"""


def fold(s):
    s = unicodedata.normalize('NFKD', s.lower())
    return ''.join(c for c in s if not unicodedata.combining(c))


def words_of(cp):
    return re.findall(r'[a-z0-9]+', fold(re.sub(r'\[[^\]?]*\]', '', cp)))   # [slovo?] je slovo, nie akord


def chords_of(cp):
    return re.findall(r'\[([^\]?]+)\]', cp)


def unnest(cp):
    """Akord vnútri neistého slova: [pa[D]ru?] -> [D][paru?]"""
    return re.sub(r'\[([^\[\]\n]*)\[([^\[\]\n?]+)\]([^\[\]\n]*\?)\]', r'[\2][\1\3]', cp)


def ask_claude(info, draft):
    user = (f"YouTube názov: {info.get('title', '')}\nKanál: {info.get('channel', '')}\n"
            f"Tónina podľa detektora: {info.get('key', '?')}\nJazyk podľa whispera: {info.get('lang', '?')}\n"
            f"Popis videa (môže obsahovať text alebo autorov):\n{info.get('description', '')[:1500]}\n\n"
            f"Prepis:\n{draft}")
    text, _ = claude.ask(MODEL, PROMPT, user, timeout=TIMEOUT)
    m = re.search(r'\{.*\}', text, re.S)
    if not m:
        raise RuntimeError('Claude nevrátil JSON')
    res = json.loads(m.group(0))
    res['chordpro'] = unnest(res.get('chordpro') or '')
    return res


def check(draft, cp):
    """Vráti dôvod zamietnutia alebo ''. Porovnáva slovník slov a akordov s prepisom."""
    a, b = set(words_of(draft)), set(words_of(cp))
    if not b and (len(a) > 12 or not chords_of(cp)):
        # bez slov je v poriadku len inštrumentálna skladba, kde model vynechal pár hovorených slov
        return 'prázdny výstup'
    new = len(b - a)
    if new > max(3, 0.45 * len(b)):  # pri pár slovách je jedna oprava hneď vysoké percento
        return f'priveľa nových slov ({new} z {len(b)})'
    ca, cb = set(chords_of(draft)), set(chords_of(cp))
    if not cb or not cb <= ca:
        return f'akordy sa zmenili: {sorted(cb - ca)}'
    # model občas potichu skončí v polovici piesne: slová poslednej pätiny musia byť vo výstupe (refrén na konci je len ®,
    # ale jeho slová tam už sú); pár posledných slov býva zle počutých, preto nestačí pozrieť len posledný riadok
    sung = [l for l in draft.split('\n') if words_of(l)]
    tail = set(w for l in sung[-max(4, len(sung) // 5):] for w in words_of(l))
    if b and len(tail & b) < 0.35 * len(tail):
        return 'chýba koniec piesne'
    return ''


# ---------------------------------------------------------------------------
# Capo a pomenovanie akordov
# ---------------------------------------------------------------------------

SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H']   # slovenské B = Bb
FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H']
PARSE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6,
         'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11, 'H': 11}  # vstup z analyze.py je anglický
# náročnosť hmatu na gitare (otvorené hmaty 0, barré viac)
EASY = {('C', ''): 0, ('G', ''): 0, ('D', ''): 0, ('A', ''): 0, ('E', ''): 0, ('A', 'm'): 0,
        ('E', 'm'): 0, ('D', 'm'): 0, ('F', ''): 1.5, ('H', 'm'): 2, ('H', ''): 2.5, ('F#', 'm'): 2.5,
        ('C', '7'): 0, ('G', '7'): 0, ('D', '7'): 0, ('A', '7'): 0, ('E', '7'): 0, ('H', '7'): 0.5,
        ('D', 'sus4'): 0, ('A', 'sus4'): 0, ('E', 'sus4'): 0, ('D', 'sus2'): 0, ('A', 'sus2'): 0,
        ('G', 'sus4'): 0.5, ('C', 'sus2'): 0.5, ('E', 'sus2'): 0.5, ('C', 'sus4'): 0.5}


def split_chord(c, names=PARSE):
    m = re.match(r'^([A-H](?:#|b)?)(.*)$', c)
    if not m or m.group(1) not in names:
        return None
    return names[m.group(1)], m.group(2)


def shape_cost(root, q):
    name = SHARP[root]
    q = q if q in ('', 'm', '7', 'sus4', 'sus2') else ('m' if q.startswith('m') else '')
    return EASY.get((name, q), 3.0)


def choose_capo(cp):
    chords = [split_chord(c) for c in chords_of(cp)]
    chords = [c for c in chords if c]
    if not chords:
        return 0
    best, best_cost = 0, None
    for capo in range(0, 6):
        cost = sum(shape_cost((r - capo) % 12, q) for r, q in chords) / len(chords) + 0.12 * capo
        if best_cost is None or cost < best_cost - 1e-9:
            best, best_cost = capo, cost
    return best


def transposer(cp, capo):
    """-> funkcia akord z prepisu -> hmat s capom a po slovensky (iný text vráti, ako je)"""
    shapes = [split_chord(c) for c in chords_of(cp)]
    roots = [(r - capo) % 12 for r, _ in filter(None, shapes)]
    # slovenské B (Bb) je vždy B; Eb/Ab namiesto D#/G# len keď ich je viac než C#/F#
    flats = sum(1 for r in roots if r in (3, 8)) > sum(1 for r in roots if r in (1, 6))
    names = FLAT if flats else SHARP

    def one(c):
        p = split_chord(c)
        if not p:
            return c
        r, q = p
        bass = ''
        if '/' in q:
            q, b = q.split('/', 1)
            pb = split_chord(b)
            bass = '/' + names[(pb[0] - capo) % 12] if pb else ''
        return names[(r - capo) % 12] + q + bass
    return one


def transpose(cp, capo):
    one = transposer(cp, capo)
    return re.sub(r'\[([^\]?]+)\]', lambda m: '[' + one(m.group(1)) + ']', cp)


def transpose_note(note, cp, capo):
    """Poznámka menuje akordy ako prepis; človek vidí pieseň s capom, preto tie isté hmaty."""
    known, one = set(chords_of(cp)), transposer(cp, capo)

    def name(m):
        c = m.group(0)
        if c in known:
            return one(c)
        # "E7/F#m": dva akordy oddelené lomkou, nie bas
        return '/'.join(map(one, c.split('/'))) if all(p in known for p in c.split('/')) else c
    # "A" na začiatku vety pred malým písmenom je spojka, nie akord
    return re.sub(r'(?<![\w#/])(?!(?:(?<=^)|(?<=[.:!?]\s))A\s[a-zá-ž])[A-H][\w#/]*(?![\w#])', name, note)


def unsplit_words(cp):
    """Akord, ktorý by sa v riadku akordov zrazil s predošlým uprostred slova, posuň na začiatok
    ďalšieho slova. Inak renderer odsunie text a roztrhne slovo ("Je žiš")."""
    out = []
    for line in cp.split('\n'):
        parts = re.split(r'(\[[^\]?]+\])', line)
        items = [[None, parts[0]]] + [[parts[i][1:-1], parts[i + 1]] for i in range(1, len(parts), 2)]
        res = [items[0]]
        for ch, text in items[1:]:
            prev = res[-1]
            clash = prev[0] is not None and len(prev[1]) < len(prev[0]) + 1
            if clash and prev[1][-1:].isalpha() and text[:1].isalpha():
                m = re.search(r'\s+', text)
                cut = m.end() if m else len(text)
                prev[1] += text[:cut]
                text = text[cut:]
            res.append([ch, text])
        out.append(''.join(('[%s]' % c if c else '') + t for c, t in res))
    return '\n'.join(out)


def compress_chords(seq):
    """G D G D G D -> /: G D :/ (ako na živom spevníku; počet sa pri akordoch nepíše,
    song_render.js by riadok s "4x" nebral ako akordový)."""
    out, i = [], 0
    while i < len(seq):
        best = None
        for p in range(2, 5):
            unit = seq[i:i + p]
            if len(unit) < p:
                break
            k = 1
            while seq[i + k * p:i + (k + 1) * p] == unit:
                k += 1
            if k >= 2 and (best is None or p * k > best[0] * best[1]):
                best = (p, k)
        if best:
            p, k = best
            out.append('/: ' + '  '.join(seq[i:i + p]) + ' :/')
            i += p * k
        else:
            out.append(seq[i])
            i += 1
    return out


def tidy_instrumentals(cp):
    """Susedné slohy iba s akordmi (dlhé pauzy v speve) spoj do jedného riadku a opakovaný
    vzor zapíš ako /: :/. Takýto riadok ide ďalej ako obyčajný text, nie ako [X]."""
    stanzas = [s.strip('\n') for s in re.split(r'\n\s*\n', cp.strip('\n'))]
    only = re.compile(r'^(\s*\[[^\]?]+\])+\s*$')
    out = []
    for s in stanzas:
        if s and all(only.match(l) for l in s.split('\n')):
            seq = chords_of(s)
            if out and isinstance(out[-1], list):
                out[-1] += seq
            else:
                out.append(seq)
        else:
            out.append(s)
    res = []
    for s in out:
        if isinstance(s, list):
            seq = [c for i, c in enumerate(s) if i == 0 or c != s[i - 1]]
            toks = compress_chords(seq)
            lines = ['  '.join(toks[j:j + 8]) for j in range(0, len(toks), 8)]
            s = '\n'.join(lines)
        res.append(s)
    return '\n\n'.join(res) + '\n'


def refine(info, draft, cache_dir=None):
    path = os.path.join(cache_dir, 'refined.json') if cache_dir else None
    # v cache je len odpoveď modelu (platí pre ten istý prepis, prompt a model);
    # kontrola, capo a úpravy akordov sa robia vždy znova
    key = hashlib.sha256('\0'.join([draft, PROMPT, MODEL]).encode()).hexdigest()
    res = None
    if path and os.path.exists(path):
        cached = json.load(open(path))
        if cached.get('key') == key:
            res = cached.get('answer')
    note, title, artist, cp, spiritual = '', '', '', draft, None
    try:
        for attempt in range(2):  # pri zamietnutí sa model pýta ešte raz
            fresh = res is None
            if fresh:
                res = ask_claude(info, draft)
            why = check(draft, res.get('chordpro', ''))
            if fresh and path:
                json.dump({'key': key, 'answer': res}, open(path, 'w'), ensure_ascii=False, indent=1)
            if not why:
                break
            if attempt == 0:
                res = None
        if why:
            note = 'Úprava textu zamietnutá (' + why + '), ostal surový prepis.'
        else:
            cp = res['chordpro']
        title, artist = res.get('title', '').strip(), res.get('artist', '').strip()
        spiritual = res.get('duchovna') if isinstance(res.get('duchovna'), bool) else None
        if not note and str(res.get('neiste') or '').strip():
            note = 'Skontroluj: ' + str(res['neiste']).strip()[:200]
    except Exception as e:  # import nesmie padnúť na LLM
        note = f'Úprava textu zlyhala: {type(e).__name__}: {str(e)[:200]}'
    capo = choose_capo(cp)
    if note.startswith('Skontroluj'):
        note = transpose_note(note, cp, capo)
    return {'title': title, 'artist': artist, 'spiritual': spiritual, 'capo': capo,
            'chordpro': tidy_instrumentals(unsplit_words(transpose(cp, capo))), 'note': note}
