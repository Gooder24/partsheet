import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SCHEMA } from '#lib/biblia/schema.ts';
import { KNIHY } from '#lib/biblia/knihy.ts';
import { sekciaDna } from '#lib/biblia/citania.ts';
import { skusobnaDb } from './skusobna.ts';

// a Bible and readings of made-up words: the real ones are not in git
process.env.PARTSHEET_CITANIA = 'nie';
const { dir } = skusobnaDb('');
{
	const d = new DatabaseSync(path.join(dir, 'biblia.sqlite'));
	d.exec(SCHEMA);
	const cislo = (zn: string) => KNIHY.find((k) => k.zn === zn)!.cislo;
	const l: [string, number, number, number, string, string][] = [
		['Jn', 3, 1, 1, 'Rozhovor v noci', 'Prišiel človek v noci.'], ['Jn', 3, 2, 0, '', 'Povedal: „Učiteľ.“'], ['Jn', 3, 16, 1, '', 'Skúšobná láska, verš.'], ['Jn', 3, 22, 1, 'Ďalší nadpis', 'Potom odišli k rieke.'],
		['Ž', 23, 1, 1, '', 'Vymyslený žalm,\nmá dva riadky.'], ['Gn', 1, 1, 1, '', 'Iná láska na začiatku.'], ['Flm', 1, 9, 1, '', 'Krátky list.']
	];
	for (const [k, kap, v, odsek, nadpis, text] of l) d.prepare('INSERT INTO vers (kniha, kap, vers, pism, odsek, nadpis, text) VALUES (?, ?, ?, ?, ?, ?, ?)').run(cislo(k), kap, v, '', odsek, nadpis, text);
	d.exec("INSERT INTO vers_fts (vers_fts) VALUES ('rebuild')");
	d.close();
}
{
	const d = new DatabaseSync(path.join(dir, 'biblia-iny.sqlite'));
	d.exec(SCHEMA);
	d.prepare('INSERT INTO preklad (meno) VALUES (?)').run('Iný preklad');
	d.prepare("INSERT INTO vers (kniha, kap, vers, pism, odsek, nadpis, text) VALUES (?, 3, 16, '', 1, '', 'Láska inými slovami.')").run(KNIHY.find((k) => k.zn === 'Jn')!.cislo);
	d.exec("INSERT INTO vers_fts (vers_fts) VALUES ('rebuild')");
	d.close();
}
const { hladajVBiblii, preklady } = await import('./biblia.ts');
const { citaniaDna, naVyber, oprav, precitajStranku } = await import('./citania.ts');
const { cisloTextu, slovo, textCisla } = await import('./texty.ts');

describe('the Bible', () => {
	it('finds a place with what is around it, and words with the New Testament first', () => {
		expect(hladajVBiblii('ján 3 16').map((x) => x.odkaz)).toEqual(['Jn 3, 16', 'Jn 3, 1-16', 'Jn 3']);
		expect(hladajVBiblii('laska').map((x) => x.odkaz)).toEqual(['Jn 3, 16', 'Gn 1, 1']);
		expect(hladajVBiblii('ján')[0]).toMatchObject({ odkaz: '', t: 'Jn' });
		expect(hladajVBiblii('flm 9')[0].odkaz).toBe('Flm 9');
		for (const q of ['', 'x', '"', 'Jn 99, 1', 'NOT', '* OR']) expect(() => hladajVBiblii(q)).not.toThrow();
	});
	it('has another translation as soon as its file is there', () => {
		expect(preklady()).toEqual([{ k: '', meno: expect.any(String) }, { k: 'iny', meno: 'Iný preklad' }]);
		expect(hladajVBiblii('jn 3, 16', 'iny')[0].ukazka).toBe('Láska inými slovami.');
		expect(slovo('b@iny:jn 3,16')).toMatchObject({ odkaz: 'b@iny:Jn 3, 16', zdroj: 'Jn 3, 16, Iný preklad', telo: { odseky: [{ r: [{ t: 'Láska inými slovami.' }] }] } });
		// a translation taken away: the main one stands in
		expect(slovo('b@niet:Jn 3, 16')!.telo.odseky[0].r[0].t).toBe('Skúšobná láska, verš.');
		for (const zly of ['b@../x:Jn 3, 16', 'b@:Jn 3, 16']) expect(slovo(zly)).toBeNull();
	});
	it('at Mass reads a place with the greeting and what the people answer', () => {
		const lud = (o: string) => textCisla(cisloTextu({ odkaz: o }))!.steps.flatMap((s) => (s.lud ?? []).map((i) => s.lines[i]));
		expect(lud('m:Jn 3, 16')).toEqual(['I s duchom tvojím.', 'Sláva tebe, Pane.', 'Chvála tebe, Kriste.']);
		expect(lud('m:Gn 1, 1')).toEqual(['Bohu vďaka.']);
		expect(lud('b:Jn 3, 16')).toEqual([]);
	});
	it('says on the screen where the words are from, or what a person wrote there', () => {
		const z = (x: Parameters<typeof cisloTextu>[0]) => [...new Set(textCisla(cisloTextu(x))!.steps.map((s) => s.zdroj ?? ''))];
		expect(z({ odkaz: 'm:Jn 3, 16' })).toContain('Jn 3, 16');
		expect(z({ odkaz: 'm:Jn 3, 16', zdroj: 'Ján o láske' })).toContain('Ján o láske');
		expect(z({ odkaz: 'm:Jn 3, 16', zdroj: '' })).toEqual(['']);
		expect(z({ t: 'Text', text: 'Slová.' })).toEqual(['']);
		expect(z({ t: 'Text', text: 'Slová.', zdroj: 'svätý Augustín' })).toEqual(['svätý Augustín']);
	});
	it('gives the words of a place with its verses, a poem line by line', () => {
		expect(slovo('b:jn 3,1-2')).toMatchObject({ odkaz: 'b:Jn 3, 1-2', a: 'Evanjelium podľa Jána', telo: { odseky: [{ proza: true, nadpis: 'Rozhovor v noci', r: [{ v: 1 }, { v: 2 }] }] } });
		expect(slovo('b:Ž 23')!.telo.odseky[0].r.map((r) => r.t)).toEqual(['Vymyslený žalm,', 'má dva riadky.']);
		for (const zly of ['b:Jn 99', 'b:', 'x:Jn 3', 'c:2027-01-17:0', 'c:../../x:0', '']) expect(slovo(zly)).toBeNull();
	});
});

// the page as lc.kbs.sk writes it: the texts are UTF-8 encoded twice, the heading of the day is not
const dvakrat = (s: string) => Buffer.from(s, 'utf8').toString('latin1');
const cast = (nadpis: string, odkaz: string, telo: string, trieda = '') => dvakrat(`<div class="lcCITANIE${trieda}"><h4>${nadpis} <span><a href="#">${odkaz.slice(0, 4)}</a>${odkaz.slice(4)}</span></h4>${telo}</div>`);
const stranka = `<body><h2  title='x'><span>3. nedeľa <span class='lcFARBA Z'>Z</span></span></h2><div class='lcHEAD'></div><div class='lcBODY'>
	${cast('Čítanie z Vymyslenej knihy', 'Iz 1, 1-2', '<h5>O čom je</h5><p>Prvý odsek čítania.</p><p>Druhý odsek.</p><p class="dovetok">Počuli sme Božie slovo.</p>')}
	${cast('Responzóriový žalm', 'Ž 23, 1', '<p class="lcRESPblock"><span>R.:</span> <span>Ty si s nami. <span class="lcMOD">alebo</span> Aleluja.</span></p><p>Prvý riadok, *<br>druhý riadok. R.</p><p>Tretí riadok, *<br>štvrtý. R.</p>', ' lcZALM')}
	${cast('Čítanie zo svätého Evanjelia podľa Jána', 'Jn 3, 1-2', '<p class="lcVPEblock"><span>Aleluja.</span> <span>Verš pred evanjeliom.</span></p><h5>Rozhovor</h5><p>Text evanjelia.</p>')}
	<p class="lcMOD">alebo kratšie</p>${cast('Čítanie zo svätého Evanjelia podľa Jána', 'Jn 3, 1', '<p>Kratší text.</p>')}</div>`;

describe('the readings of a day', () => {
	const s = precitajStranku(stranka);
	it('are read from the page with their refrain, verse and shorter form', () => {
		expect(oprav(dvakrat('Ježiš šťastný'))).toBe('Ježiš šťastný');
		expect(oprav('Ježiš, ňa')).toBe('Ježiš, ňa');
		expect(s).toHaveLength(1);
		expect(s[0].meno).toBe('3. nedeľa');
		expect(s[0].l.map((c) => [c.co, c.odkaz, c.alebo ?? false])).toEqual([['citanie', 'Iz 1, 1-2', false], ['zalm', 'Ž 23, 1', false], ['evanjelium', 'Jn 3, 1-2', false], ['evanjelium', 'Jn 3, 1', true]]);
		expect(s[0].l[0]).toMatchObject({ nadpis: 'Čítanie z Vymyslenej knihy', veta: 'O čom je', odseky: [{ r: [{ t: 'Prvý odsek čítania.' }] }, { r: [{ t: 'Druhý odsek.' }] }] });
		expect(s[0].l[1]).toMatchObject({ refren: 'Ty si s nami.', odseky: [{ r: [{ t: 'Prvý riadok,' }, { t: 'druhý riadok.' }] }, { r: [{ t: 'Tretí riadok,' }, { t: 'štvrtý.' }] }] });
		expect(s[0].l[2].vers).toBe('Aleluja. Verš pred evanjeliom.');
	});
	it('belong to the Mass with the Gospel of the calendar, else by the time of the day', () => {
		const m = (meno: string, odkaz: string) => ({ meno, l: [{ ...s[0].l[2], odkaz }] }), sekcie = [m('Štvrtok, Na rannú omšu', 'Lk 1, 67-79'), m('Narodenie Pána, Vigília', 'Mt 1, 1-25')];
		expect(sekciaDna(sekcie, { vecer: true })).toBe(1);
		expect(sekciaDna(sekcie, {})).toBe(0);
		expect(sekciaDna(sekcie, { citania: { c: [], z: '', e: 'Mt 1,1–25' } })).toBe(1);
	});
	it('are kept beside the database, and what is said at Mass goes with them', async () => {
		expect(await citaniaDna('2027-01-17')).toBeNull();
		fs.mkdirSync(path.join(dir, 'citania'));
		fs.writeFileSync(path.join(dir, 'citania', '2027-01-17.json'), JSON.stringify(s));
		expect(naVyber('2027-01-17', (await citaniaDna('2027-01-17'))!).map((x) => [x.i, x.zaciatok])).toEqual([[0, 'Prvý odsek čítania.'], [1, 'Ty si s nami.'], [2, 'Text evanjelia.'], [3, 'Kratší text.']]);
		const ev = (o: string) => textCisla(cisloTextu({ odkaz: o }))!, naOmsi = ev('c:2027-01-17:2');
		expect(naOmsi).toMatchObject({ title: 'Jn 3, 1-2', artist: 'Rozhovor' });
		expect(naOmsi.steps.map((x) => [x.lines, x.lud])).toEqual([
			[['Aleluja. Verš pred evanjeliom.'], undefined], [['Pán s vami.', 'I s duchom tvojím.', 'Čítanie zo svätého Evanjelia podľa Jána.', 'Sláva tebe, Pane.'], [1, 3]], [['Text evanjelia.'], undefined], [['Počuli sme slovo Pánovo.', 'Chvála tebe, Kriste.'], [1]]]);
		expect(ev('a:2027-01-17:2').steps.flatMap((x) => x.lud ?? [])).toEqual([]);
		// the people answer after every strophe, on the same slide
		expect(ev('c:2027-01-17:1').steps.map((x) => x.lines)).toEqual([['Žalm', 'Ž 23, 1'], ['Ty si s nami.'], ['Prvý riadok,', 'druhý riadok.', 'Ty si s nami.'], ['Tretí riadok,', 'štvrtý.', 'Ty si s nami.']]);
	});
});

it('the same words have the same number, which the queue of a plátno can hold', () => {
	const n = cisloTextu({ t: 'Prosby', text: 'K.: Za nás.\nR.: Prosíme ťa.' });
	expect(Number.isSafeInteger(n)).toBe(true);
	expect(cisloTextu({ text: 'K.: Za nás.\nR.: Prosíme ťa.', t: 'Prosby' })).toBe(n);
	expect(textCisla(n)).toMatchObject({ title: 'Prosby', steps: [{ lines: ['Za nás.', 'Prosíme ťa.'], lud: [1] }] });
	expect(textCisla(n - 1)).toBeNull();
	expect(textCisla(-250)).toBeNull();
});
