import crypto from 'node:crypto';
import { subor } from './subor.ts';
import { pasaz, preklady } from './biblia.ts';
import { citaniaTu, jedno } from './citania.ts';
import { popisCitania, teloCitania, zOdkazu, type Citanie } from '#lib/biblia/citania.ts';
import { citajOdkaz, odkazBiblie, pisOdkaz, zBiblie } from '#lib/biblia/odkaz.ts';
import { kroky, teloTextu, type Telo } from '#lib/program/telo.ts';
import type { ProgSong } from '#lib/premietanie.ts';

// The words of a programme that are not songs, by what the programme keeps of them: a place in the Bible ("b:Jn 1, 1-18"),
// a reading of a day ("c:…", "a:…", lib/biblia/citania.ts) or a text someone wrote. `zdroj` is where the words are from,
// as the screen says it.
export interface Slovo { odkaz: string; nazov: string; t: string; a: string; telo: Telo; zdroj: string }
const EVANJELISTI: Record<string, string> = { Mt: 'Matúša', Mk: 'Marka', Lk: 'Lukáša', Jn: 'Jána' };

/** What a programme's `odkaz` stands for; null when it is not one, or its words are not here. */
export function slovo(odkaz: string): Slovo | null {
	const c = zOdkazu(odkaz);
	if (c) {
		const x = jedno(citaniaTu(c.d) ?? [], c.i);
		return x ? { odkaz, nazov: x.co === 'zalm' ? 'Žalm' : x.co === 'evanjelium' ? 'Evanjelium' : 'Čítanie', ...popisCitania({ ...x, zaciatok: x.refren ?? x.odseky[0].r[0].t.slice(0, 90) }), telo: teloCitania(x, c.omsa), zdroj: x.odkaz } : null;
	}
	const b = zBiblie(odkaz), o = b && citajOdkaz(b.miesto), telo = o && pasaz(o, b.preklad);
	if (!o || !telo) return null;
	const t = pisOdkaz(o), kto = EVANJELISTI[o.kniha.zn], co: Citanie['co'] = kto ? 'evanjelium' : o.kniha.zalm ? 'zalm' : 'citanie';
	const spolu = { odkaz: odkazBiblie(t, b.omsa, b.preklad), t, a: o.kniha.nazov, zdroj: b.preklad ? `${t}, ${preklady().find((p) => p.k === b.preklad)?.meno ?? ''}`.replace(/, $/, '') : t };
	// at Mass it is read as any other reading, with the greeting and what the people answer
	if (b.omsa) return { ...spolu, nazov: co === 'zalm' ? 'Žalm' : kto ? 'Evanjelium' : 'Čítanie', telo: teloCitania({ co, nadpis: kto ? `Čítanie zo svätého Evanjelia podľa ${kto}` : o.kniha.nazov, odkaz: t, veta: '', odseky: telo.odseky }, true) };
	return { ...spolu, nazov: o.kniha.zalm ? 'Žalm' : 'Božie slovo', telo: { uvod: [o.kniha.nazov, t], ...telo } };
}

export const NAJVIAC_ZNAKOV = 8000;
/** A text of one's own as it is kept: spaces and line ends tidied, an empty line between paragraphs. */
export const cistyText = (v: unknown) => String(v ?? '').slice(0, 2 * NAJVIAC_ZNAKOV).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, NAJVIAC_ZNAKOV);

// In the queue of a plátno everything is a number, also on a device that keeps it without a signal: words get one made
// of themselves, so the same words have the same one everywhere, and data/texty.json says what it stands for:
// { "<number>": { odkaz } | { t, text } }, with `zdroj` when a person wrote where it is from.
type Zapis = ({ odkaz: string } | { t: string; text: string }) & { zdroj?: string };
const zapisane = subor<Record<string, Zapis>>('texty.json', {});
const OD = 1e14, KOLKO = 8e15;
/** The number of these words in a queue, kept for good the first time it is asked for. */
export function cisloTextu(z: Zapis): number {
	const zdroj = z.zdroj === undefined ? {} : { zdroj: z.zdroj }, co: Zapis = 'odkaz' in z ? { odkaz: z.odkaz, ...zdroj } : { t: z.t, text: z.text, ...zdroj };
	const n = -(OD + Number(BigInt(`0x${crypto.createHash('sha1').update(JSON.stringify(co)).digest('hex').slice(0, 15)}`) % BigInt(KOLKO)));
	if (!zapisane.look()[n]) zapisane.write({ ...zapisane.read(), [n]: co });
	return n;
}

// cut into slides once: a press of Ďalej asks for them again
const hotove = new Map<number, ProgSong>();
/** What a number of cisloTextu shows on a plátno; null when it is not one or its words are gone. */
export function textCisla(id: number): ProgSong | null {
	if (id > -OD) return null;
	const je = hotove.get(id);
	if (je) return je;
	const z = zapisane.look()[id], s = z && 'odkaz' in z ? slovo(z.odkaz) : null;
	if (!z || ('odkaz' in z && !s)) return null;
	const song: ProgSong = { id, title: 'odkaz' in z ? s!.t : z.t || 'Text', artist: 'odkaz' in z ? s!.a : 'vlastný text', drafted: false, problems: [], steps: 'odkaz' in z ? kroky(s!.nazov, s!.telo, z.zdroj ?? s!.zdroj) : kroky(z.t || 'Text', teloTextu(z.text), z.zdroj) };
	if (hotove.size > 200) hotove.delete(hotove.keys().next().value!);
	hotove.set(id, song);
	return song;
}
