import { describe, expect, it } from 'vitest';
import { BUTTONS, harmonika, heligonka } from './buttons.ts';
import { chordOf, moveChord, withChords } from './harmony.ts';
import { GUITAR, STYLES, UKULELE, arrange, holdable, shapes, type Tab } from './strings.ts';
import { rows } from './rows.ts';
import { QUARTER, parseTune, struck } from './tune.ts';

const abc = (body: string, key = 'C', meter = '4/4') => `X:1\nT:Skúška\nM:${meter}\nL:1/8\nK:${key}\n${body}\n`;
const POLKA = abc('"C"c2 c2|"G7"B2 G2|"C"c e g e|"G7"d2 "C"c2|]\nw: A nič ka du šič ka moja zlat- á moja hej', 'C', '2/4');
const WALTZ = abc('"F"A2 A2 c2|f4 "C"e2|"F"c4 A2|"C"B2 G2 E2|"F"F6|]', 'F', '3/4');
const LONG = abc('|:"Am"E3 A B c|"Dm"d4- d2 z2|(3"G"dcB G2 "C"E4:|', 'Am');

describe('parseTune', () => {
	it('reads lengths, ties, triplets, accidentals and words', () => {
		const t = parseTune(abc('^F2 F/G/ =F-F|(3ABc z2|', 'G') + 'w: Je-den dva _ tri | štyri päť šesť');
		expect(struck(t).map((n) => n.midi)).toEqual([66, 66, 67, 65, 69, 71, 72]);
		expect(t.bars[0]!.notes.map((n) => n.len)).toEqual([QUARTER, QUARTER / 4, QUARTER / 4, QUARTER / 2, QUARTER / 2]);
		expect(t.bars[1]!.notes[0]!.len).toBe(QUARTER / 3);
		expect(t.bars[0]!.notes[0]!.lyric).toBe('Je-');
	});
	it('knows a pickup from a short bar and 6/8 from 3/4', () => {
		const t = parseTune(abc('G|ABc cBA|G3 G3|', 'C', '6/8'));
		expect(t.bars[0]!.from).toBe(QUARTER * 2.5);
		expect([t.bars[1]!.beat, t.bars[1]!.split]).toEqual([QUARTER * 1.5, 3]);
	});
});

describe('chords', () => {
	it('reads them as Akordy writes them: H is B natural, B is B flat', () => {
		expect([chordOf('H7')!.root, chordOf('B')!.root, chordOf('Bb')!.root, chordOf('G/H')!.bass]).toEqual([11, 10, 10, 11]);
		expect(moveChord('Am7', 2)).toBe('Hm7');
		expect(chordOf('slovo')).toBeNull();
	});
	it('makes them up only for a tune that has none', () => {
		expect(withChords(parseTune(POLKA)).made).toBe(false);
		const bare = withChords(parseTune(abc('c4 e4|g4 e4|f4 a4|g4 B4|c8|]')));
		expect(bare.made).toBe(true);
		const names = bare.tune.bars.map((b) => b.chords.at(0)?.name);
		expect(names[0]).toBe('C');
		expect(names[2]).toBe('F');
		expect(names[4] ?? bare.tune.bars[4]!.chords.length).toBeTruthy();
	});
});

/** What the tab sounds like at each place, the melody apart. */
const melody = (tab: Tab, tuning: readonly number[]) => tab.bars.flatMap((b) => b.slots.filter((s) => !s.held)
	.flatMap((s) => s.plucks.filter((p) => p.melody).map((p) => tuning[p.string]! + p.fret - tab.shift)));

describe('arrange', () => {
	const tunes = { POLKA, WALTZ, LONG };
	for (const [name, text] of Object.entries(tunes)) for (const on of [GUITAR, UKULELE]) for (const st of STYLES) {
		if (!(st.on as readonly string[]).includes(on.id)) continue;
		it(`${name}, ${on.id}, ${st.label}: the melody stays and a hand can hold it`, () => {
			const tune = parseTune(text);
			const tab = arrange(tune, on, st.id)!;
			expect(melody(tab, on.tuning)).toEqual(struck(tune).map((n) => n.midi));
			for (const [i, b] of tab.bars.entries()) {
				expect(b.slots.reduce((a, s) => a + s.len, 0)).toBe(tune.bars[i]!.len);
				for (const s of b.slots) {
					expect(holdable(s.plucks)).toBe(true);
					expect(new Set(s.plucks.map((p) => p.string)).size).toBe(s.plucks.length);
					const top = s.plucks.find((p) => p.melody);
					if (on === GUITAR && top) for (const p of s.plucks) if (!p.melody) expect(on.tuning[p.string]! + p.fret).toBeLessThan(on.tuning[top.string]! + top.fret);
				}
			}
			const added = tab.bars.flatMap((b) => b.slots.flatMap((s) => s.plucks.filter((p) => !p.melody))).length;
			if (st.id === 'melodia') expect(added).toBe(0);
			else expect(added).toBeGreaterThan(2);
		});
	}
	it('puts the bass of a waltz on one and the chord after it', () => {
		const first = arrange(parseTune(WALTZ), GUITAR, 'umca')!.bars[0]!;
		expect(first.slots[0]!.plucks.some((p) => p.string >= 3 && !p.melody)).toBe(true);
	});
	it('keeps the capo away when asked', () => {
		expect(arrange(parseTune(abc('"Eb"e4 g4|"Bb"f4 d4|"Eb"e8|]', 'Eb')), GUITAR, 'basy', 0)!.capo).toBe(0);
	});
	it('knows the open chords', () => {
		const best = (n: string) => shapes(chordOf(n)!, GUITAR)[0]!.frets.join(' ');
		expect(best('Em')).toBe('0 0 0 2 2 0');
		expect(best('Am').startsWith('0 1 2 2 0')).toBe(true);
		expect(shapes(chordOf('C')!, UKULELE)[0]!.frets).toEqual([3, 0, 0, 0]);
	});
});

describe('heligónka', () => {
	it('has the buttons of printed songs', () => {
		// Drietomskou dolinou and Do rána je malá chvíľa (pesnicky.orava.sk)
		const at = (row: number, n: number, dir: string) => BUTTONS.find((b) => b.row === row && b.n === n && b.dir === dir)!.midi;
		expect([at(2, 5, 'tlak'), at(2, 3, 'tlak')]).toEqual([69, 60]);
		expect([at(2, 5, 'tah'), at(2, 4, 'tah')]).toEqual([70, 67]);
		expect([at(1, 8, 'tah'), at(1, 5, 'tah')]).toEqual([74, 65]);
		expect([at(1, 9, 'tah'), at(1, 6, 'tah')]).toEqual([77, 69]);
	});
	it('plays the tune with the bellows one way at a time, basses under it', () => {
		for (const text of [POLKA, WALTZ]) for (const two of [true, false]) {
			const tune = parseTune(text);
			const h = heligonka(tune, two)!;
			const cols = h.bars.flatMap((b) => b.slots);
			expect(cols.filter((c) => c.press.length && !c.held).map((c) => c.press[0]!.midi - h.shift)).toEqual(struck(tune).map((n) => n.midi));
			for (const c of cols) for (const b of c.press) expect(b.dir).toBe(c.dir);
			if (!two) expect(cols.every((c) => c.press.length < 2)).toBe(true);
			else expect(cols.some((c) => c.press.length === 2)).toBe(true);
		}
		expect(heligonka(parseTune(WALTZ))!.bars[0]!.slots.map((c) => c.bass)).toEqual(['F', 'f', 'f']);
	});
	it('says no to a tune it does not have', () => {
		expect(heligonka(parseTune(abc('C,^C,D,^D, E,F,^F,G,|^G,A,^A,B, C^CD^D|')))).toBeNull();
	});
});

describe('mouth organ', () => {
	it('blows and draws the scale, and bends what is between', () => {
		const row = (t: string) => harmonika(parseTune(abc(t)))!;
		const h = row('c d e f|g a b c\'|');
		expect(h.harp).toBe('C');
		expect(h.bars.flatMap((b) => b.slots.map((s) => (s.blow!.draw ? -1 : 1) * s.blow!.hole))).toEqual([4, -4, 5, -5, 6, -6, -7, 7]);
		expect([h.bends, h.missing]).toEqual([0, 0]);
	});
});

it('rows fill the width and squeeze a bar that is wider', () => {
	const bars = Array.from({ length: 5 }, () => ({ slots: [1, 2, 3, 4] }));
	const lines = rows(bars, () => 30, 300, 10);
	expect(lines.map((l) => l.length)).toEqual([2, 2, 1]);
	expect(lines[0]!.at(-1)!.x + lines[0]!.at(-1)!.w).toBeCloseTo(300);
	expect(rows(bars.slice(0, 1), () => 100, 300, 10)[0]![0]!.w).toBeCloseTo(300);
});
