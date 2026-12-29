import type { Step } from '#lib/slides.ts';

// The words of a line of a programme that is not a song: a reading, the psalm, a prayer, the petitions, someone's own
// text. The same words go to the page, to print and to the screen, with who says them: what the people answer stands out
// everywhere.

/** Who says a line: `l` the people together, `k` the priest or a reader before an answer; without it, just a text. */
export interface Riadok { t: string; kto?: 'l' | 'k'; v?: number }
/** `proza`: the lines run on as one paragraph (verses of a story); otherwise each stands on a line of its own.
 *  `spolu`: said over one slide, never apart from the paragraph before it (the refrain after a strophe). */
export interface Odsek { r: Riadok[]; proza?: true; nadpis?: string; spolu?: true }
/** `uvod`: the first slide, what is going to be read; a page has it as the title of the row already. */
export interface Telo { uvod?: string[]; odseky: Odsek[] }

/** A text as people write it: an empty line starts another paragraph, a line that begins with "R.:" or "Ľ.:" is what the
 *  people say, one with "K.:" what the priest or the reader says before it. */
export function teloTextu(text: string): Telo {
	return { odseky: text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((o): Odsek => ({ r: o.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).map((l): Riadok => {
		const m = /^(R|Ľ|Ľud|V|Všetci|K|L|Lektor|Kňaz)\s*\.?\s*:\s*(.+)$/.exec(l);
		return m ? { t: m[2], kto: /^(R|Ľ|V)/.test(m[1]) ? 'l' : 'k' } : { t: l };
	}) })).filter((o) => o.r.length) };
}

const SIRKA = 42, RIADKOV = 6;
const len = (s: string) => [...s].length;

/** A sentence or more over as few lines as it needs, about as long as each other; a one-letter word (a, i, k, v, z) never ends a line. */
export function zalom(text: string, max = SIRKA): string[] {
	const slova = text.split(/\s+/).filter(Boolean).reduce<string[]>((l, w) => { const p = l.at(-1); if (p !== undefined && /(^| )\p{L}$/u.test(p)) l[l.length - 1] = `${p} ${w}`; else l.push(w); return l; }, []);
	const lam = (sirka: number) => {
		const out: string[] = [];
		for (const w of slova) {
			const p = out.at(-1);
			if (p !== undefined && len(p) + 1 + len(w) <= sirka) out[out.length - 1] = `${p} ${w}`;
			else out.push(w);
		}
		return out;
	};
	const n = lam(max).length;
	let sirka = Math.max(1, Math.ceil(len(text) / n));
	while (sirka < max && lam(sirka).length > n) sirka++;
	return lam(sirka);
}

/** A long paragraph as pieces that fit a slide, cut between sentences, else after a comma, else between words. */
function kusy(text: string, max = RIADKOV * SIRKA * 0.86): string[] {
	if (len(text) <= max) return [text];
	const n = Math.ceil(len(text) / max), ciel = text.length / n;
	const rez = (re: RegExp) => [...text.matchAll(re)].map((m) => m.index + m[0].length).filter((i) => i > max * 0.3 && i <= max && text.length - i > max * 0.15);
	const miesta = [rez(/[.!?…][“"”’)]*\s+/g), rez(/[,;:–][“"”’)]*\s+/g), rez(/\s+/g)].find((l) => l.length) ?? [];
	if (!miesta.length) return [text];
	const at = miesta.reduce((a, b) => (Math.abs(b - ciel) < Math.abs(a - ciel) ? b : a));
	return [text.slice(0, at).trim(), ...kusy(text.slice(at).trim(), max)];
}

type Slajd = { l: string; kto?: 'l' | 'k' }[];
/** Lines on the screen as steps: which of them the people say goes along. */
const krok = (label: string, r: Slajd, note = ''): Omit<Step, 'part' | 'of'> => {
	const lud = r.flatMap((x, i) => (x.kto === 'l' ? [i] : []));
	return { label, note, lines: r.map((x) => x.l), ...(lud.length ? { lud } : {}) };
};
const ocisluj = (l: Omit<Step, 'part' | 'of'>[]): Step[] => l.map((s, i) => ({ ...s, part: i + 1, of: l.length }));

/** The slides of a text: a paragraph starts a new one, an answer of the people stays with what it answers. `zdroj` stands
 *  on each of them but the first, which says it itself. */
export function kroky(label: string, telo: Telo, zdroj = ''): Step[] {
	const slajdy: Slajd[] = [];
	for (const o of telo.odseky) {
		if (o.proza) {
			for (const k of kusy(o.r.map((x) => x.t).join(' ').replace(/\s*\n\s*/g, ' '))) {
				const r: Slajd = zalom(k).map((l) => ({ l })), p = slajdy.at(-1);
				// two short paragraphs of a story share a slide
				if (p && p.every((x) => !x.kto) && p.length + r.length <= RIADKOV - 1) p.push(...r);
				else slajdy.push(r);
			}
			continue;
		}
		// what is said before an answer, with the answer: these never part
		const dvojice: Slajd[] = [];
		for (const [i, x] of o.r.entries()) {
			const casti = kusy(x.t.replace(/\s*\n\s*/g, ' ')).map((k): Slajd => zalom(k).map((l) => ({ l, ...(x.kto ? { kto: x.kto } : {}) })));
			if (x.kto === 'l' && o.r[i - 1]?.kto !== 'l' && dvojice.length) dvojice.at(-1)!.push(...casti.shift()!);
			dvojice.push(...casti);
		}
		const zaciatok = slajdy.length;
		for (const [i, d] of dvojice.entries()) {
			const p = slajdy.at(-1);
			if (p && ((i === 0 && o.spolu) || (slajdy.length > zaciatok && p.length + d.length <= RIADKOV))) p.push(...d);
			else slajdy.push([...d]);
		}
	}
	const uvod = (telo.uvod ?? []).flatMap((t) => zalom(t)).map((l) => ({ l }));
	return ocisluj([...(uvod.length ? [krok(label, uvod)] : []), ...slajdy.map((s) => ({ ...krok(label, s), ...(zdroj ? { zdroj } : {}) }))]);
}
export { krok, ocisluj };
