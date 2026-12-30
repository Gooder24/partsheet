// An ABC tune as notes in time, for everything that is not drawn by abcjs: tabs, the heligónka table, chords made up
// from the melody. One voice only (the first), the top note of a chord, without grace notes. Lengths are in ticks.
import { ACC, PC, fifthsOf, signature } from './edit.ts';

/** Ticks of a quarter note: divides by 3, 5, 7 and 8, so tuplets and thirty-seconds stay whole. */
export const QUARTER = 840;

export type TuneNote = {
	/** from the start of its bar */
	at: number;
	len: number;
	/** null is a rest */
	midi: number | null;
	/** the syllable sung on it, with a hyphen when the word goes on */
	lyric?: string;
	/** held over from the note before: it is not struck again */
	held?: boolean;
};
export type TuneBar = {
	notes: TuneNote[];
	chords: { at: number; name: string }[];
	len: number;
	/** where in a full bar this one starts: a pickup starts late */
	from: number;
	/** ticks of a whole bar and of one beat; a beat of 6/8 is three eighths */
	full: number;
	beat: number;
	/** how many parts a beat falls into: 2, in 6/8 3 */
	split: number;
	repeatStart?: boolean;
	repeatEnd?: boolean;
	/** a double or final bar line after it */
	end?: boolean;
	/** "1" or "2" of a repeated part */
	ending?: string;
};
export type Tune = { bars: TuneBar[]; key: string; meter: string };

type Meter = { text: string; full: number; beat: number; split: number } | null;

function meterOf(field: string): Meter {
	const t = field.trim();
	const m = t === 'C' ? ['', '4', '4'] : t === 'C|' ? ['', '2', '2'] : /^(\d+(?:\+\d+)*)\s*\/\s*(\d+)/.exec(t);
	if (!m) return null;
	const den = Number(m[2]);
	const num = m[1]!.split('+').reduce((s, v) => s + Number(v), 0);
	if (!num || !den) return null;
	const unit = (QUARTER * 4) / den;
	const three = den >= 8 && num % 3 === 0;
	return { text: `${num}/${den}`, full: num * unit, beat: three ? unit * 3 : den >= 8 ? unit * 2 : unit, split: three ? 3 : 2 };
}

const NOTE = /^(\^\^|\^|__|_|=)?([A-Ga-gzx])([,']*)(\d*)(\/*)(\d*)/;
const BAR = /^(?::*\|\]|\[\||:*\|+:*|::)/;

function times(num: string, slashes: string, den: string): number {
	const n = num ? Number(num) : 1;
	return slashes ? n / (den ? Number(den) : 2 ** slashes.length) : n;
}

/** The syllables of a w: line, each for one note; null skips a note, '_' holds the one before, '|' goes to the next bar. */
function syllables(line: string): (string | null)[] {
	const out: (string | null)[] = [];
	for (const word of line.replace(/\\-/g, '\u2011').split(/\s+/).filter(Boolean)) {
		for (const m of word.matchAll(/[*_|]|-|[^*_|-]+/g)) {
			const t = m[0];
			if (t === '*') out.push(null);
			else if (t === '_' || t === '|') out.push(t);
			else if (t === '-') {
				const last = out.at(-1);
				// "a--b" and " - " give the extra hyphen a note of its own
				if (typeof last === 'string' && !/[-_|]$/.test(last)) out[out.length - 1] = last + '-';
				else out.push('_');
			} else out.push(t.replace(/~/g, ' ').replace(/\u2011/g, '-'));
		}
	}
	return out;
}

export function parseTune(abc: string): Tune {
	const bars: TuneBar[] = [];
	let meter = null as Meter;
	let unit = null as number | null;
	let key = 'C';
	let sig: Record<string, number> = {};
	let inBody = false;
	let voice = '';
	let firstVoice: string | null = null;
	let carried: Record<string, number> = {};
	let cur: TuneBar | null = null;
	let broken = 1;
	let tie = false;
	let last: TuneNote | null = null;
	let sung: { note: TuneNote; bar: number }[] = [];
	let worded = false;
	let startNext = false;
	let endingNext: string | undefined;

	const unitNow = () => unit ?? (meter && meter.full < QUARTER * 3 ? QUARTER / 4 : QUARTER / 2);
	const field = (name: string, value: string) => {
		if (name === 'M') meter = meterOf(value);
		else if (name === 'L') {
			const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(value);
			if (m) unit = (QUARTER * 4 * Number(m[1])) / Number(m[2]);
		} else if (name === 'K') {
			if (/^\s*[A-G]/.test(value)) {
				if (!inBody) key = value.trim().split(/\s+/)[0]!;
				sig = signature(fifthsOf(value));
			}
		} else if (name === 'V' && inBody) {
			voice = value.trim().split(/\s+/)[0] ?? '';
			firstVoice ??= voice;
		}
	};
	const bar = () => {
		if (!cur) {
			cur = { notes: [], chords: [], len: 0, from: 0, full: meter?.full ?? 0, beat: meter?.beat ?? QUARTER, split: meter?.split ?? 2 };
			if (startNext) cur.repeatStart = true;
			if (endingNext) cur.ending = endingNext;
			startNext = false;
			endingNext = undefined;
			bars.push(cur);
		}
		return cur;
	};
	const close = (sign: string) => {
		const b = (cur ?? bars.at(-1)) as TuneBar | null;
		if (b) {
			if (/^:/.test(sign)) b.repeatEnd = true;
			if (/\|\||\]|\[\|/.test(sign) && !/^\[\|/.test(sign)) b.end = true;
		}
		if (/:$/.test(sign)) startNext = true;
		cur = null;
		carried = {};
	};

	for (const raw of abc.replace(/\r\n?/g, '\n').split('\n')) {
		const head = /^([A-Za-z]):(.*)$/.exec(raw);
		if (head) {
			if (head[1] === 'w') {
				if (!worded && (firstVoice === null || voice === firstVoice)) {
					let i = 0;
					for (const s of syllables(head[2]!)) {
						if (s === '|') {
							const at = sung[i - 1]?.bar;
							while (i < sung.length && sung[i]!.bar === at) i++;
							continue;
						}
						const n = sung[i++];
						if (n && s && s !== '_') n.note.lyric = s;
					}
					worded = true;
				}
				continue;
			}
			field(head[1]!, head[2]!);
			if (head[1] === 'K') inBody = true;
			continue;
		}
		if (!inBody || !raw.trim() || raw.startsWith('%')) continue;
		if (firstVoice !== null && voice !== firstVoice) continue;
		sung = [];
		worded = false;
		let line = raw.replace(/(?<!\\)%.*$/, '').replace(/![^!\n]*!|\+[^+\n]*\+/g, ' ').replace(/\{[^}]*\}/g, ' ');
		let tuplet: { left: number; factor: number } | null = null;
		let overlay = false;
		while (line.length) {
			const inline = /^\[([A-Za-z]):([^\]]*)\]/.exec(line);
			if (inline) {
				field(inline[1]!, inline[2]!);
				line = line.slice(inline[0].length);
				continue;
			}
			const sign = BAR.exec(line);
			if (sign) {
				close(sign[0]);
				overlay = false;
				line = line.slice(sign[0].length);
				const ending = /^\s*\[?(\d+(?:[,-]\d+)*)/.exec(line);
				if (ending) {
					endingNext = ending[1];
					line = line.slice(ending[0].length);
				}
				continue;
			}
			const ending = /^\[(\d+(?:[,-]\d+)*)/.exec(line);
			if (ending) {
				endingNext = ending[1];
				line = line.slice(ending[0].length);
				continue;
			}
			if (line[0] === '&') overlay = true;
			if (overlay) {
				line = line.slice(1);
				continue;
			}
			const quoted = /^"([^"]*)"/.exec(line);
			if (quoted) {
				const name = quoted[1]!.trim();
				if (name && !/^[\^_<>@]/.test(name)) {
					const b = bar();
					b.chords.push({ at: b.len, name });
				}
				line = line.slice(quoted[0].length);
				continue;
			}
			const t = /^\((\d)(?::(\d*))?(?::(\d*))?/.exec(line);
			if (t) {
				const p = Number(t[1]);
				const q = t[2] ? Number(t[2]) : (({ 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }) as Record<number, number>)[p] ?? (meter?.split === 3 ? 3 : 2);
				tuplet = { left: t[3] ? Number(t[3]) : p, factor: q / p };
				line = line.slice(t[0].length);
				continue;
			}
			const rests = /^Z(\d*)/.exec(line);
			if (rests) {
				for (let k = Number(rests[1] || 1); k > 0; k--) {
					const b = bar();
					b.len = b.full || QUARTER * 4;
					b.notes.push({ at: 0, len: b.len, midi: null });
					if (k > 1) close('|');
				}
				last = null;
				line = line.slice(rests[0].length);
				continue;
			}
			// the top note of a chord is the tune
			const chord = /^\[([^\]|:]*)\](\d*)(\/*)(\d*)/.exec(line);
			const inner = chord ? [...chord[1]!.matchAll(new RegExp(NOTE.source.slice(1), 'g'))].filter((n) => !/[zx]/.test(n[2]!)) : [];
			const one = chord ? null : NOTE.exec(line);
			if (inner.length || one) {
				const b = bar();
				const pitch = (n: RegExpMatchArray | RegExpExecArray): number | null => {
					const letter = n[2]!;
					if (/[zx]/.test(letter)) return null;
					const upper = letter.toUpperCase();
					const octave = (letter === upper ? 4 : 5) + (n[3]!.match(/'/g)?.length ?? 0) - (n[3]!.match(/,/g)?.length ?? 0);
					if (n[1] !== undefined) carried[upper + octave] = ACC[n[1]]!;
					return (octave + 1) * 12 + PC[upper]! + (carried[upper + octave] ?? sig[upper] ?? 0);
				};
				const midi = one ? pitch(one) : Math.max(...inner.map((n) => pitch(n)!));
				let len = unitNow() * (one ? times(one[4]!, one[5]!, one[6]!) : times(chord![2]!, chord![3]!, chord![4]!) * times(inner[0]![4]!, inner[0]![5]!, inner[0]![6]!));
				if (tuplet) {
					len *= tuplet.factor;
					if (--tuplet.left <= 0) tuplet = null;
				}
				len = Math.round(len * broken);
				broken = 1;
				const note: TuneNote = { at: b.len, len, midi };
				if (tie && last?.midi === midi && midi !== null) note.held = true;
				tie = false;
				b.notes.push(note);
				b.len += len;
				if (midi !== null) sung.push({ note, bar: bars.length });
				last = note;
				line = line.slice((one ?? chord)![0].length);
				const more = /^\s*(-|>+|<+)/.exec(line);
				if (more?.[1] === '-') tie = true;
				else if (more) {
					// a > b: the first takes half of the second
					const f = 2 ** -more[1]!.length;
					const first = more[1]![0] === '>' ? 2 - f : f;
					b.len += Math.round(len * first) - len;
					note.len = Math.round(len * first);
					broken = 2 - first;
				}
				if (more) line = line.slice(more[0].length);
				continue;
			}
			line = line.slice(1);
		}
	}
	const full = bars.filter((b) => b.notes.length);
	full.forEach((b, i) => {
		if (b.full && b.len < b.full && (i === 0 || full[i - 1]!.repeatEnd || full[i - 1]!.end)) b.from = b.full - b.len;
	});
	return { bars: full, key, meter: (meter as Meter)?.text ?? '' };
}

/** Every struck note of the tune, held notes joined to the one they hold. `at` is from the start of the tune. */
export type Struck = { at: number; len: number; midi: number; bar: number; lyric?: string };
export function struck(tune: Tune): Struck[] {
	const out: Struck[] = [];
	let start = 0;
	tune.bars.forEach((b, bar) => {
		for (const n of b.notes) {
			if (n.midi === null) continue;
			const last = out.at(-1);
			if (n.held && last) last.len += n.len;
			else out.push({ at: start + n.at, len: n.len, midi: n.midi, bar, ...(n.lyric && { lyric: n.lyric }) });
		}
		start += b.len;
	});
	return out;
}
