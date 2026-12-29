import { describe, expect, it, vi } from 'vitest';
import { dbRows, skusobnaDb } from './skusobna.ts';

// the programmes below are around this day
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T12:00:00Z') });

// the real schema with a few songs: 10 in C, 900011 made in Partsheet, without chords, 12 private to Boris, 13 waiting for a check
const { file } = skusobnaDb(`INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna Malá', '', ''), (3, 'boris', 'Boris', '', '');
	INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content) VALUES
		(10, 'Príď, Pane', 'Zbor', 2, 1, 0, '', '', 'C          G' || char(10) || 'Príď, Pane Ježišu'), (900011, 'Ďakujeme ti', NULL, 2, 1, 0, '', '', 'Ďakujeme ti, Pane'),
		(12, 'Tajná', NULL, 3, 0, 0, '', '', 'G' || char(10) || 'Tajná pieseň'), (13, 'Nová', NULL, 2, 1, 1, '', '', 'D' || char(10) || 'Nová pieseň');
	INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, coalesce(artist, ''), lyrics_of(content) FROM songs;
	INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs)
		VALUES (5, 'Tábor', 'leto', 2, 1, '2026-06-01', '2026-06-01', '1-Ráno', '1-10,');`);
const { cleanProgram, podlaDna, prePripravu, program, ulozProgram, zoznamProgramov } = await import('./program.ts');
const { songbook } = await import('./manager.ts');
const { removeSongbook } = await import('./songbookEdit.ts');
const { song } = await import('./songs.ts');
const { apply, claim, newScreen, programOf, songbooksToLoad } = await import('./premietanie.ts');
const { cleanZaradenie, saveZaradenie, zaradeniePiesne } = await import('./zaradenie.ts');
const { deleteSong } = await import('./edit.ts');

const anna = { id: 2, username: 'anna', name: 'Anna Malá', admin: false }, boris = { id: 3, username: 'boris', name: 'Boris', admin: false };
const zapis = (x: unknown) => { const f = new FormData(); f.set('program', JSON.stringify(x)); return f; };
const omsa = { typ: 'omsa', den: '2026-12-20', druh: 'mladeznicke', dlzka: 60, tema: '', meno: '', polozky: [
	{ miesto: 'vstup', nazov: 'Vstup', druh: 'piesen', id: 10, t: 'Príď, Pane', a: 'Zbor', k: 'D', pk: 'C', min: 4 },
	{ miesto: 'zalm', nazov: 'Žalm', druh: 'text', t: 'Ž 89', a: 'spieva žalmista', min: 2 },
	{ miesto: 'prijimanie', nazov: 'Prijímanie', druh: 'jks', id: -250, t: 'čokoľvek', min: 4 },
	{ miesto: 'pridane1', nazov: 'Modlitba', druh: 'modlitba', modlitba: 'anjel', t: 'čokoľvek', min: 2 },
	{ miesto: 'zaver', nazov: 'Záver', druh: 'piesen', id: 900011, t: 'Ďakujeme ti', k: null, pk: null, min: 4 }
] };
const uloz = (x: unknown, user = anna, id?: number) => {
	const edit = cleanProgram(zapis(x), user, id);
	if (typeof edit === 'string') throw new Error(edit);
	return ulozProgram(user, edit, id);
};

describe('a programme from the form', () => {
	it('takes the titles of hymns and prayers from the server, and keeps a key only when it moves the song', () => {
		const edit = cleanProgram(zapis(omsa), anna);
		expect(edit).toMatchObject({ den: '2026-12-20', tony: { 10: 'D' } });
		expect(typeof edit === 'string' ? [] : edit.polozky.map((x) => [x.druh, x.t, x.a])).toEqual([['piesen', 'Príď, Pane', 'Zbor'], ['text', 'Ž 89', 'spieva žalmista'],
			['jks', expect.not.stringMatching('čokoľvek'), 'JKS 250'], ['modlitba', 'Anjel Pána', undefined], ['piesen', 'Ďakujeme ti', '']]);
	});
	it('keeps how it was made: the hour, the eve, the readings and the way songs were picked, and nothing else', () => {
		const nove = { cas: '18:00', predvecer: true, citaniaZ: '2026-12-25:3', podla: 'nalada', nalada: 'pokojna', ordinar: 'a:krska' };
		expect(cleanProgram(zapis({ ...omsa, ...nove }), anna)).toMatchObject(nove);
		const zle = cleanProgram(zapis({ ...omsa, cas: '25:00', predvecer: 'ano', citaniaZ: '../../x:0', podla: 'constructor', nalada: 'x', ordinar: 'a:<b>' }), anna);
		for (const k of Object.keys(nove)) expect(zle).not.toHaveProperty(k);
		const vecerne = cleanProgram(zapis({ ...omsa, ...nove, typ: 'vecerne' }), anna);
		expect(vecerne).toMatchObject({ cas: '18:00' });
		for (const k of ['predvecer', 'citaniaZ', 'podla', 'ordinar']) expect(vecerne).not.toHaveProperty(k);
	});
	it('says what is wrong', () => {
		const x = (zmena: object) => cleanProgram(zapis({ ...omsa, ...zmena }), anna);
		expect(x({ den: '2027-03-26' })).toMatch(/omša neslávi/);
		expect(x({ den: 'hocikedy' })).toMatch(/v kalendári nie je/);
		expect(x({ polozky: [] })).toMatch(/prázdny/);
		expect(x({ polozky: [omsa.polozky[0], omsa.polozky[0]] })).toMatch(/neprišiel celý/);
		expect(x({ polozky: [{ ...omsa.polozky[0], id: 12, t: 'Tajná' }] })).toMatch(/Tajná.*vyber inú/);
		expect(x({ polozky: [{ ...omsa.polozky[2], id: -9999 }] })).toMatch(/JKS 9999 nepoznám/);
		expect(cleanProgram(new FormData(), anna)).toMatch(/neprišiel celý/);
	});
});

describe('a saved programme', () => {
	const id = uloz(omsa);
	it('is a songbook with its places as chapters and its keys', () => {
		const b = songbook(id, null)!;
		expect(b.name).toBe('4. adventná nedeľa');
		expect(b.chapters.map((c) => [c.name, c.songs.map((s) => [s.id, s.key])])).toEqual([['Vstup', [[10, 'D']]], ['Záver', [[900011, null]]]]);
	});
	it('opens with every line, the songs as they are now', () => {
		const p = program(id, null)!;
		expect(p.polozky.map((x) => x.t)).toEqual(['Príď, Pane', 'Ž 89', expect.any(String), 'Anjel Pána', 'Ďakujeme ti']);
		expect(p.polozky[0]).toMatchObject({ k: 'D', pk: 'C', a: 'Zbor' });
		expect(p.den.nazov).toBe('4. adventná nedeľa');
		expect(p.owner).toBe('Anna');
		expect(zoznamProgramov().map((x) => x.id)).toEqual([id]);
		expect(prePripravu(anna, id).minule).toEqual([]);
		expect(prePripravu(anna).minule).toEqual([{ id, d: '2026-12-20', piesne: [10, 900011] }]);
	});
	it('stands in the list by its day: the next one first, then the past ones from the last', () =>
		expect(['2026-11-01', '2027-05-16', '2026-12-01', '2026-12-17', '2026-12-20'].sort(podlaDna)).toEqual(['2026-12-17', '2026-12-20', '2027-05-16', '2026-12-01', '2026-11-01']));
	it('is not named among the songbooks of a song', () => expect(song(10, null)!.songbooks).toEqual(['Tábor']));
	it('goes to Premietanie line by line: songs, the number of a hymn and the whole prayer', () => {
		const kod = newScreen();
		claim(kod, anna, 'Kostol');
		apply(kod, { op: 'book', id }, anna);
		const { songs } = programOf(kod)!;
		expect(songs.map((s) => s.title)).toEqual(program(id, null)!.polozky.filter((x) => x.druh !== 'text').map((x) => x.t));
		expect(songs[1].steps.map((s) => s.lines[0])).toEqual(['JKS 250']);
		expect(songs[2].steps.length).toBeGreaterThan(3);
		expect(songs[2].steps.every((s) => s.lines.length <= 4)).toBe(true);
		// the order can be changed with them in it, and what nobody has is left out
		apply(kod, { op: 'queue', ids: [-250, 900011, -9999, 10] }, anna);
		expect(programOf(kod)!.songs.map((s) => s.id)).toEqual([-250, 900011, 10]);
		expect(songbooksToLoad()).toEqual([{ id, name: '4. adventná nedeľa', kedy: '20. 12. 2026' }, { id: 5, name: 'Tábor' }]);
	});
	it('keeps readings, prayers and texts of its own, and projects them with who says what', () => {
		const riadok = { min: 2, a: '' }, cely = uloz({ ...omsa, texty: true, polozky: [omsa.polozky[0], { ...riadok, miesto: 'uvod', nazov: 'Úvod', druh: 'modlitba', modlitba: 'pozdrav_omse', t: 'x' },
			{ ...riadok, miesto: 'prosby', nazov: 'Prosby', druh: 'vlastny', t: 'Prosby veriacich', text: ' K.:  Za nás. \r\nR.: Prosíme ťa.\n\n\n\nKoniec ' }, { ...riadok, miesto: 'pridane1', nazov: 'Text', druh: 'vlastny', t: '', text: '' },
			{ ...riadok, miesto: 'pridane2', nazov: 'Desiatok ruženca', druh: 'modlitba', modlitba: 'r_svetla_2', t: 'x' }] });
		const p = program(cely, null)!;
		expect(p.texty).toBe(true);
		expect(p.polozky[2]).toMatchObject({ t: 'Prosby veriacich', text: 'K.: Za nás.\nR.: Prosíme ťa.\n\nKoniec' });
		const kod = newScreen();
		claim(kod, anna, 'Kaplnka');
		apply(kod, { op: 'book', id: cely }, anna);
		// an empty text has nothing to show
		expect(programOf(kod)!.songs.map((s) => s.title)).toEqual(['Príď, Pane', 'Začiatok omše', 'Prosby veriacich', 'Ktorý zjavil seba samého na svadbe v Káne']);
		expect(programOf(kod)!.songs[2].steps[0]).toMatchObject({ lines: ['Za nás.', 'Prosíme ťa.'], lud: [1] });
		// something said in the middle of it, by its words alone
		expect(apply(kod, { op: 'add', t: 'Zamyslenie', text: 'Buď ticho.' }, null)).toMatch(/prihlásiť/);
		apply(kod, { op: 'add', t: 'Zamyslenie', text: 'Buď ticho.' }, anna);
		apply(kod, { op: 'add', modlitba: 'r_svetla_1' }, anna);
		expect(programOf(kod)!.songs.map((s) => s.title).slice(1, 3)).toEqual(['Ktorý bol pokrstený v Jordáne', 'Zamyslenie']);
		expect(apply(kod, { op: 'add', odkaz: 'b:Jn 3, 16' }, anna)).toBe('Taký text nemáme.');
		expect(cleanProgram(zapis({ ...omsa, polozky: [{ ...riadok, miesto: 'slovo', nazov: 'x', druh: 'slovo', odkaz: 'b:Jn 3, 16', t: 'Jn 3, 16' }] }), anna)).toMatch(/Jn 3, 16 sa nenašiel/);
		removeSongbook(anna, cely);
	});
	it('says when it is, on the evening before its day, and what the screen says about its words', () => {
		const vecer = uloz({ ...omsa, cas: '18:30', predvecer: true, polozky: [omsa.polozky[0], { miesto: 'prosby', nazov: 'Zamyslenie', druh: 'vlastny', t: 'Zamyslenie', text: 'Buď ticho.', zdroj: ' svätý  Augustín ', min: 2 }] });
		expect(zoznamProgramov().find((x) => x.id === vecer)).toMatchObject({ d: '2026-12-19', cas: '18:30' });
		expect(songbooksToLoad()[0]).toMatchObject({ id: vecer, kedy: '19. 12. 2026 18:30' });
		const kod = newScreen();
		claim(kod, anna, 'Kaplnka 2');
		apply(kod, { op: 'book', id: vecer }, anna);
		expect(programOf(kod)!.songs[1].steps.map((s) => s.zdroj)).toEqual(['svätý Augustín']);
		expect(programOf(kod)!.songs[0].steps[0].zdroj).toBeUndefined();
		// the songs of a saved programme are the ones this person plays
		expect(prePripravu(anna).moje[10]).toBeGreaterThan(prePripravu(anna, vecer).moje[10]);
		expect(prePripravu(boris).moje[10]).toBeUndefined();
		removeSongbook(anna, vecer);
	});
	it('changes in place: another day, another song, a name of its own, and the old key goes', () => {
		uloz({ ...omsa, den: '2026-12-24v', meno: 'Polnočná', polozky: [{ ...omsa.polozky[0], id: 13, t: 'Nová', k: 'D', pk: 'D' }, omsa.polozky[1]] }, anna, id);
		const p = program(id, null)!;
		expect([p.name, p.den.vecer, p.polozky.length]).toEqual(['Polnočná', true, 2]);
		expect(p.polozky[0]).toMatchObject({ t: 'Nová', k: 'D', naKontrolu: true });
		expect(p.polozky[0].pk).toBeUndefined();
	});
	it('says so when a song of it is gone', () => {
		const druhy = uloz({ ...omsa, polozky: [omsa.polozky[4]] });
		deleteSong(anna, 900011);
		expect(program(druhy, null)!.polozky[0]).toMatchObject({ druh: 'prazdne', t: 'Pieseň už nie je v spevníku' });
		removeSongbook(anna, druhy);
		expect(program(druhy, null)).toBeNull();
	});
	it('does not give the title of a private song to others', () => {
		const tajny = uloz({ ...omsa, typ: 'vecerne', polozky: [{ ...omsa.polozky[0], id: 12, t: 'Tajná', k: 'G', pk: 'G' }] }, boris);
		expect(program(tajny, boris)).toMatchObject({ polozky: [{ t: 'Tajná' }] });
		expect(JSON.stringify(program(tajny, null))).not.toContain('Tajná');
		expect(program(tajny, anna)!.polozky[0]).toMatchObject({ druh: 'prazdne', t: 'Súkromná pieseň' });
	});
});

describe('where a song fits', () => {
	it('is guessed until a person says it, and can go back', () => {
		expect(zaradeniePiesne(10, null)).toMatchObject({ potvrdene: false, clovek: false, key: 'C' });
		const f = new FormData();
		for (const [k, v] of Object.entries({ ord: '', casti: 'zaver,vstup,hocico,zaver', obdobia: 'advent', temy: 'maria', chvaly: '', zivost: '9', poznamka: ' len  v decembri ' })) f.set(k, v);
		saveZaradenie(anna, 10, cleanZaradenie(f));
		expect(zaradeniePiesne(10, null)).toMatchObject({ ord: null, casti: ['zaver', 'vstup'], obdobia: ['advent'], zivost: 3, adoracia: false, poznamka: 'len v decembri', potvrdene: true, clovek: true });
		// a liturgical song is its part of the Mass and nothing else
		f.set('ord', 'svaty');
		expect(cleanZaradenie(f)).toMatchObject({ ord: 'svaty', casti: [], temy: [], chvaly: [], adoracia: false });
		saveZaradenie(anna, 10, null);
		expect(zaradeniePiesne(10, null)).toMatchObject({ potvrdene: false, clovek: false });
	});
	it('follows a text saved again in the same second at the same length', () => {
		expect(zaradeniePiesne(13, null)?.key).toBe('D');
		dbRows(file, "UPDATE songs SET content = 'E' || substr(content, 2) WHERE id = 13");
		expect(zaradeniePiesne(13, null)?.key).toBe('E');
	});
	it('is not told of a private song to others', () => {
		expect(zaradeniePiesne(12, anna)).toBeNull();
		expect(zaradeniePiesne(12, boris)).toMatchObject({ title: 'Tajná', sukromna: true, moja: true });
	});
});
