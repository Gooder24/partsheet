import { describe, expect, it } from 'vitest';
import { isChordLine } from '@partsheet/engine';
import { fitSize, longestLine, wrapSheet } from './fit.ts';

describe('fitSize', () => {
	it('shrinks a long line to the width', () => {
		// 50 columns of a 0.6 em font in 300 px: 10 px
		expect(fitSize(50, 300, 0.6, 17)).toBe(10);
		expect(fitSize(40, 360, 0.6, 17)).toBe(15);
	});
	it('never grows past the chosen size', () => {
		expect(fitSize(20, 800, 0.6, 17)).toBe(17);
	});
	it('stops at a readable minimum and leaves the rest to scrolling', () => {
		expect(fitSize(120, 300, 0.6, 17)).toBe(10);
		expect(fitSize(120, 300, 0.6, 17, 12)).toBe(12);
	});
	it('keeps the chosen size before the width is known', () => {
		expect(fitSize(50, 0, 0.6, 17)).toBe(17);
	});
});

describe('longestLine', () => {
	it('counts characters, not bytes, and ignores trailing spaces', () => {
		expect(longestLine('Am   C\nŽiadna škoda   \nx')).toBe(12);
	});
});

describe('wrapSheet', () => {
	const wrap = (content: string, width: number) => wrapSheet(content, width, isChordLine);
	const col = (line: string, word: string) => line.indexOf(word);

	it('breaks a chord line with its text so each chord stays over its syllable', () => {
		const sheet = ['D              Hm           G', 'Mesto spí už do tmy schúlené dnes'].join('\n');
		const out = wrap(sheet, 20);
		expect(out).toEqual(['D              Hm', 'Mesto spí už do tmy', '        G', 'schúlené dnes']);
		expect(col(out[0], 'Hm')).toBe(15);
		// the same letter of the text sits under Hm as before the break
		expect(out[1][15]).toBe('Mesto spí už do tmy schúlené dnes'[15]);
	});

	it('keeps the offset when the second piece starts with a chord over the middle of a word', () => {
		const sheet = ['C                 Am', 'Malý púčik lásky velikej'].join('\n');
		const out = wrap(sheet, 12);
		// Am was over the e of velikej and still is
		expect(out).toEqual(['C', 'Malý púčik', 'lásky', ' Am', 'velikej']);
	});

	it('pairs chords written under the text with the line above them', () => {
		const sheet = ['Mesto spí už do tmy schúlené dnes', 'D              Hm           G', 'Malý púčik lásky', 'A'].join('\n');
		const out = wrap(sheet, 20);
		expect(out.slice(0, 4)).toEqual(['Mesto spí už do tmy', 'D              Hm', 'schúlené dnes', '        G']);
		expect(out.slice(4)).toEqual(['Malý púčik lásky', 'A']);
	});

	it('leaves short lines and the blank lines between stanzas alone', () => {
		const sheet = 'G\nSláva\n\nAm\nBohu';
		expect(wrap(sheet, 20)).toEqual(['G', 'Sláva', '', 'Am', 'Bohu']);
	});

	it('cuts a word longer than the screen where the screen ends', () => {
		expect(wrap('Hallelujaaaaaaaa', 10)).toEqual(['Hallelujaa', 'aaaaaa']);
	});

	it('never gives a line longer than the width', () => {
		const sheet = ['D                        Dmaj7             Hm            Em             A7                   D A7', 'Mesto spí už do tmy schúlené, za ním v biednej maštali v sene leží dieťa, dýcha dnes prvý krát.'].join('\n');
		for (const w of [20, 33, 40, 57]) for (const line of wrap(sheet, w)) expect([...line].length).toBeLessThanOrEqual(w);
	});

	it('keeps every chord below its original lyric character in Mesto spí, including D5#', () => {
		const lyrics = 'Malý púčik lásky velikej z devy klíči skromnej a čistej, chveje sa, veď víta ho tma a chlad.';
		const chords = 'D                                     D5#        Hm            Em         A7             D    A7';
		const anchors = (text: string, line: string) => [...line.matchAll(/\S+/g)].map((m) => [m[0], text[m.index] ?? ' ']);
		for (const width of [20, 33, 40, 57]) {
			const out = wrap(`${lyrics}\n${chords}`, width);
			const actual = out.flatMap((line, i) => isChordLine(line) ? anchors(out[i - 1], line) : []);
			expect(actual).toEqual(anchors(lyrics, chords));
			expect(out.filter((line) => !isChordLine(line)).join('').replace(/\s/g, '')).toBe(lyrics.replace(/\s/g, ''));
		}
	});

	it('wraps parenthesized chord qualities with the words below them', () => {
		const sheet = 'D/A E(sus4)          E\nnaše srdcia požehnané sú';
		const out = wrap(sheet, 16);
		expect(out.filter(isChordLine).join(' ')).toContain('E(sus4)');
		const chordIndex = out.findIndex((line) => line.includes('E(sus4)'));
		expect(out[chordIndex + 1][out[chordIndex].indexOf('E(sus4)')]).toBe(' ');
	});

	it('does not pair the opening hymn credit or an Intro heading with the chords below it', () => {
		for (const heading of ['Hymna 17. Svetových dni mládeže, Toronto 2002 úprava Lukáš Žofčin', 'Intro:']) {
			const out = wrap(`${heading}\nA                   D/A\nTen, ktorého sme uzreli bol Pán.`, 20);
			const firstChord = out.findIndex(isChordLine);
			expect(out[firstChord]).toBe('A');
			expect(out[firstChord + 1]).toBe('Ten, ktorého sme');
		}
	});

	it('keeps a blank lyric row for trailing chords so they do not sit on the next chord row', () => {
		expect(wrap('C           G\nKrátky\nD\nNový text', 8).slice(0, 6)).toEqual(['C', 'Krátky', 'G', '', 'D', 'Nový']);
		expect(wrap('Krátky\nC           G', 8)).toEqual(['Krátky', 'C', '', 'G']);
	});
});
