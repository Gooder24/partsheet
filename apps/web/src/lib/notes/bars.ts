// Bars of an ABC tune that are not as long as its meter (M:) says: a sign the notes are written wrong, such as notes a
// model guessed from a photo. A pickup at the start, the last bar and a bar next to a repeat or a double bar may be
// shorter; no bar may be longer. The import saves no notes with such a bar, the notes editor warns about it.

type Frac = [number, number];
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const frac = (n: number, d: number): Frac => {
	const g = gcd(n, d) || 1;
	return [n / g, d / g];
};
const add = (a: Frac, b: Frac) => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const mul = (a: Frac, b: Frac) => frac(a[0] * b[0], a[1] * b[1]);
const cmp = (a: Frac, b: Frac) => a[0] * b[1] - b[0] * a[1];

export type BarProblem = { bar: number; voice: string; length: string; meter: string; notes: string };

type Meter = { text: string; full: Frac; den: number } | null;

/** "4/4", "6/8", "2+3/8", "C", "C|"; null for "none" or a free meter. */
function meterOf(field: string): Meter {
	const t = field.trim();
	if (t === 'C') return { text: '4/4', full: [1, 1], den: 4 };
	if (t === 'C|') return { text: '2/2', full: [1, 1], den: 2 };
	const m = /^(\d+(?:\+\d+)*)\s*\/\s*(\d+)/.exec(t);
	if (!m) return null;
	const den = Number(m[2]);
	const num = m[1]!.split('+').reduce((s, v) => s + Number(v), 0);
	return num && den ? { text: `${num}/${den}`, full: frac(num, den), den } : null;
}

/** A length as ABC writes it after a note: "" 1, "2", "/" a half, "//" a quarter, "3/2", "/4". */
function lengthOf(num: string, slashes: string, den: string): Frac {
	const n = num ? Number(num) : 1;
	if (!slashes) return [n, 1];
	return frac(n, den ? Number(den) : 2 ** slashes.length);
}

const NOTE = /^(?:\^\^|\^|__|_|=)?([A-Ga-gzx])[,']*(\d*)(\/*)(\d*)/;
const CHORD = /^\[((?:[\^_=]*[A-Ga-g][,']*[\d/]*\s*-?)+)\](\d*)(\/*)(\d*)/;
const BAR = /^(?:\[\||\|\]|:*\|+:*|::)/;

type Bar = { voice: string; n: number; len: Frac; meter: Meter; afterSection: boolean; beforeSection: boolean; notes: string; whole: boolean };

/** Every bar of the tune with its length, per voice, in the order written. */
function barsOf(abc: string): Bar[] {
	const bars: Bar[] = [];
	let meter = null as Meter;
	let unit = null as Frac | null;
	let inBody = false;
	type Voice = { n: number; len: Frac; notes: string; afterSection: boolean; any: boolean; whole: boolean };
	const voices = new Map<string, Voice>();
	let voice = '';
	const cur = () => {
		let v = voices.get(voice);
		if (!v) voices.set(voice, (v = { n: 0, len: [0, 1], notes: '', afterSection: false, any: false, whole: false }));
		return v;
	};
	const close = (section: boolean) => {
		const v = cur();
		if (v.any) bars.push({ voice, n: ++v.n, len: v.len, meter, afterSection: v.afterSection, beforeSection: section, notes: v.notes.trim(), whole: v.whole });
		Object.assign(v, { len: [0, 1], notes: '', any: false, whole: false, afterSection: section });
	};
	// L: missing is 1/16 under a meter shorter than 3/4, else 1/8
	const unitNow = (): Frac => unit ?? (meter && cmp(meter.full, [3, 4]) < 0 ? [1, 16] : [1, 8]);
	const field = (name: string, value: string) => {
		if (name === 'M') meter = meterOf(value);
		else if (name === 'L') {
			const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(value);
			if (m) unit = frac(Number(m[1]), Number(m[2]));
		} else if (name === 'V' && inBody) voice = value.trim().split(/\s+/)[0] ?? '';
	};

	for (const raw of abc.replace(/\r\n?/g, '\n').split('\n')) {
		const head = /^([A-Za-z]):(.*)$/.exec(raw);
		if (head) {
			field(head[1]!, head[2]!);
			if (head[1] === 'K') inBody = true;
			continue;
		}
		if (!inBody) continue;
		// comments, chord names and text in quotes, decorations and grace notes take no time
		let line = raw.replace(/(?<!\\)%.*$/, '').replace(/"[^"]*"/g, ' ').replace(/![^!\n]*!|\+[^+\n]*\+/g, ' ').replace(/\{[^}]*\}/g, ' ');
		let tuplet: { left: number; factor: Frac } | null = null;
		while (line.length) {
			const inline = /^\[([A-Za-z]):([^\]]*)\]/.exec(line);
			if (inline) {
				if (inline[1] === 'V') close(false);
				field(inline[1]!, inline[2]!);
				line = line.slice(inline[0].length);
				continue;
			}
			const bar = BAR.exec(line);
			if (bar) {
				close(bar[0] !== '|');
				line = line.slice(bar[0].length).replace(/^\d+(?:[,-]\d+)*/, '');
				continue;
			}
			// an ending "[1" after a bar line
			const ending = /^\[\d+(?:[,-]\d+)*/.exec(line);
			if (ending) {
				line = line.slice(ending[0].length);
				continue;
			}
			const t = /^\((\d)(?::(\d*))?(?::(\d*))?/.exec(line);
			if (t) {
				const p = Number(t[1]);
				const compound = !!meter && meter.den === 8 && meter.full[0] * 8 / meter.full[1] % 3 === 0;
				const q = t[2] ? Number(t[2]) : ({ 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 } as Record<number, number>)[p] ?? (compound ? 3 : 2);
				tuplet = { left: t[3] ? Number(t[3]) : p, factor: frac(q, p) };
				line = line.slice(t[0].length);
				continue;
			}
			const multi = /^Z(\d*)/.exec(line);
			if (multi) {
				// a rest of whole bars is as long as the meter, whatever it is
				const v = cur();
				v.any = true;
				v.whole = true;
				v.notes += multi[0];
				line = line.slice(multi[0].length);
				continue;
			}
			const chord = CHORD.exec(line);
			const note = chord ? null : NOTE.exec(line);
			if (chord || note) {
				const m = (chord ?? note)!;
				let len = mul(lengthOf(m[2]!, m[3]!, m[4]!), unitNow());
				if (chord) len = mul(len, lengthOf(...splitLen(chord[1]!)));
				if (tuplet) {
					len = mul(len, tuplet.factor);
					if (--tuplet.left <= 0) tuplet = null;
				}
				const v = cur();
				v.len = add(v.len, len);
				v.any = true;
				v.notes += m[0] + ' ';
				line = line.slice(m[0].length);
				continue;
			}
			line = line.slice(1);
		}
	}
	for (const name of voices.keys()) {
		voice = name;
		close(false);
	}
	return bars;
}

/** The length written after the first note of a chord: "[C2E2G2]" is a half note. */
function splitLen(inner: string): [string, string, string] {
	const m = /^[\^_=]*[A-Ga-g][,']*(\d*)(\/*)(\d*)/.exec(inner.trim());
	return m ? [m[1]!, m[2]!, m[3]!] : ['', '', ''];
}

const lengthText = (len: Frac, den: number) => {
	const n = (len[0] * den) / len[1];
	return Number.isInteger(n) ? `${n}/${den}` : `${len[0]}/${len[1]}`;
};

/** The bars whose length does not fit the meter, each with what it has and what it should have. */
export function barProblems(abc: string): BarProblem[] {
	const bars = barsOf(abc);
	const voices = new Set(bars.map((b) => b.voice));
	const out: BarProblem[] = [];
	for (const name of voices) {
		const mine = bars.filter((b) => b.voice === name);
		mine.forEach((b, i) => {
			if (!b.meter || b.whole) return;
			const c = cmp(b.len, b.meter.full);
			if (c === 0) return;
			if (c < 0 && (i === 0 || i === mine.length - 1 || b.afterSection || b.beforeSection)) return;
			out.push({ bar: b.n, voice: voices.size > 1 ? name : '', length: lengthText(b.len, b.meter.den), meter: b.meter.text, notes: b.notes });
		});
	}
	return out;
}

/** The problems in one sentence: the first three bars, then how many more. */
export function barsSummary(problems: BarProblem[]): string {
	if (!problems.length) return '';
	const one = (p: BarProblem) => `takt ${p.bar}${p.voice ? ` (hlas ${p.voice})` : ''} má ${p.length} namiesto ${p.meter}`;
	const more = problems.length - 3;
	return problems.slice(0, 3).map(one).join(', ') + (more > 0 ? ` a ďalších ${more}` : '');
}
