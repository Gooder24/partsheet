#!/usr/bin/env python3
"""Cuts the fonts of the app to the letters its songs use: python3 scripts/pisma.py (needs fonttools and brotli).

Writes apps/web/src/lib/ds/pisma/: per face the letters of Slovak, Czech, Polish, Hungarian and German with punctuation,
and two stylesheets. pisma.css names those; ine.css names the whole @fontsource files for every other letter, so a song
in Cyrillic or with a rare sign still gets the same typeface, only a moment later. Latin and Latin Extended stay two
files, as in @fontsource: joined they would kern into each other and every line would come out a little different."""
import re
from pathlib import Path
from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / 'apps/web/node_modules/@fontsource'
OUT = ROOT / 'apps/web/src/lib/ds/pisma'
FACES = [('atkinson-hyperlegible-next', 400), ('atkinson-hyperlegible-next', 700), ('atkinson-hyperlegible-mono', 400), ('atkinson-hyperlegible-mono', 700),
         ('sofia-sans-condensed', 700), ('sofia-sans-condensed', 800), ('sofia-sans-extra-condensed', 800)]
SMALL = 'áäčďéíĺľňóôŕšťúýž' + 'ěřů' + 'ąćęłńśźż' + 'öőüű' + 'ß'
KEEP = set(range(0x20, 0x7f)) | {ord(c) for c in SMALL + SMALL.replace('ß', '').upper() + '\u00a0–—‘’‚“”„…®×´·•°↑↓−'}
# signs a few songs and pages have besides; and what is not seen at all: a font without it is not worth waiting for
KEEP |= {ord(c) for c in 'ãŒˆ†²€©«»‹›'}
# and what else French, Spanish, Italian and Portuguese songs need (Noël, Señor): the first of them opens without a signal too
KEEP |= {ord(c) for c in 'àâæçèêëîïìñòõùûœÿ' + 'ÀÂÃÆÇÈÊËÎÏÌÑÒÕÙÛŸ' + '¿¡'}
UNSEEN = {0xad, *range(0x200b, 0x2010), *range(0x202a, 0x202f), *range(0x2060, 0x2065), 0xfeff}
KEEP |= UNSEEN
FEATURES = ['ccmp', 'locl', 'mark', 'mkmk', 'kern', 'liga', 'calt', 'clig', 'rlig', 'rvrn', 'tnum', 'lnum', 'pnum']


def codes(text):
    out = set()
    for part in text.split(','):
        a, _, b = part.strip()[2:].partition('-')
        out |= set(range(int(a, 16), int(b or a, 16) + 1))
    return out


def ranges(points):
    out, points = [], sorted(points)
    for p in points:
        if out and out[-1][1] == p - 1:
            out[-1][1] = p
        else:
            out.append([p, p])
    return ','.join(f'U+{a:X}' + (f'-{b:X}' if b > a else '') for a, b in out)


def face(family, weight, url, points):
    return f"@font-face{{font-family:'{family}';font-style:normal;font-display:swap;font-weight:{weight};src:url({url}) format('woff2');unicode-range:{ranges(points)}}}\n"


OUT.mkdir(exist_ok=True)
for f in OUT.glob('*.woff2'):
    f.unlink()
ours, others = '', ''
for name, weight in FACES:
    css = (FONTS / name / f'{weight}.css').read_text()
    for block in re.findall(r'@font-face \{(.*?)\}', css, re.S):
        family = re.search(r"font-family: '([^']+)'", block)[1]
        file = re.search(r'files/([\w-]+)\.woff2', block)[1]
        o = subset.Options(flavor='woff2', layout_features=FEATURES, hinting=False, notdef_outline=True, glyph_names=False)
        font = subset.load_font(str(FONTS / name / 'files' / f'{file}.woff2'), o)
        # a sign the font does not have (@fontsource names it anyway) would be a download for nothing
        points = codes(re.search(r'unicode-range: ([^;]+);', block)[1]) & set(font.getBestCmap())
        kept = set()
        if '-latin' in file:
            kept = KEEP & points
            s = subset.Subsetter(o)
            s.populate(unicodes=kept)
            s.subset(font)
            subset.save_font(font, str(OUT / f'pismo-{file}.woff2'), o)
            ours += face(family, weight, f'./pismo-{file}.woff2', kept)
        others += face(family, weight, f'@fontsource/{name}/files/{file}.woff2', points - kept - UNSEEN)
HEAD = '/* made by scripts/pisma.py, the fonts are under the SIL Open Font License 1.1, as in @fontsource */\n'
(OUT / 'pisma.css').write_text(HEAD + ours)
(OUT / 'ine.css').write_text(HEAD + others)
print(sum(f.stat().st_size for f in OUT.glob('*.woff2')), 'bytes in', len(list(OUT.glob('*.woff2'))), 'files')
