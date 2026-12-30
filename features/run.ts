// node features/run.ts [name…]: the built app on a fresh sample database with one signed-in user, then every
// features/*.spec.ts (or the named ones) against it. Exits 1 when any fails. Runs in node 24 (the app and the sample
// database use node:sqlite, which bun lacks).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf } from '../packages/engine/src/index.js';
import { KNIHY } from '../apps/web/src/lib/biblia/knihy.ts';
import { SCHEMA } from '../apps/web/src/lib/biblia/schema.ts';
import { naplnKatalog, otvorZoznam, type Piesen } from '../apps/web/src/lib/server/zoznamDb.ts';

const root = path.join(import.meta.dirname, '..');
const web = path.join(root, 'apps', 'web');
if (!fs.existsSync(path.join(web, 'build', 'index.js'))) {
	console.error('features: no build in apps/web/build, run `pnpm build` first');
	process.exit(1);
}
const wanted = process.argv.slice(2);
const specs = fs.readdirSync(import.meta.dirname).filter((f) => f.endsWith('.spec.ts') && (!wanted.length || wanted.includes(f.replace(/\.spec\.ts$/, ''))));
if (!specs.length) {
	console.error(`features: nothing to run for ${wanted.join(' ')}`);
	process.exit(1);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-features-'));
const out = path.join(root, 'overenie', 'features');
fs.mkdirSync(out, { recursive: true });
const db = path.join(dir, 'features.sqlite');
const built = spawnSync(process.execPath, [path.join(root, 'scripts', 'sample-db.mjs'), db], { stdio: 'inherit' });
if (built.status !== 0) process.exit(1);
const d = new DatabaseSync(db);
// one transaction for the fixtures: row by row, every insert was its own commit (30 s on e540, 106 s in CI on asus)
d.exec("BEGIN");
d.exec("INSERT OR IGNORE INTO categories (id, name) VALUES (8, 'Duchovné'), (9, 'Ľudovky')");
d.exec("INSERT INTO users (username, name, password_hash, created) VALUES ('tester', 'Tester', '', '2026-12-07'), ('druhy', 'Druhý človek', '', '2026-12-17')");
// kontrola.spec.ts: two of tester's songs wait for a check against their recording (words taken down from a video); a third
// is „bez kontroly“ too, but the import was sure of its words
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const tag = Number(d.prepare("INSERT INTO tags (name) VALUES ('overiť s nahrávkou')").run().lastInsertRowid);
	for (const [id, title, video] of [[990001, 'Bude to dobré', 'jqXM6yYy2T0'], [990002, 'Tráva', 'aaaaaaaaaaa']] as const) {
		d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, views)
			VALUES (?, ?, 'Miro Jaroš', ?, 0, 1, ?, '2026-12-14', '2026-12-14', ?, 0)`)
			.run(id, title, tester, `https://www.youtube.com/watch?v=${video}`, `1. Prvý riadok piesne ${title}`);
		d.prepare('INSERT INTO song_tags (song_id, tag_id) VALUES (?, ?)').run(id, tag);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, title, 'Miro Jaroš', `1. Prvý riadok piesne ${title}`);
	}
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, original_title, original_artist, original_url, chord_checks, created, modified, content, views)
		VALUES (990003, 'Zebra', 'Miro Jaroš', ?, 1, 1, 'https://www.youtube.com/watch?v=bbbbbbbbbbb', 'Kôň', 'Iný spevák', 'https://supermusic.cz/kon', '["2. riadok: C alebo Am"]', '2026-12-14', '2026-12-14', 'Zbor: spolu\nC\nIstý riadok piesne Zebra', 0)`).run(tester);
	d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(990003, 'Zebra', 'Miro Jaroš', 'Istý riadok piesne Zebra');
}
// nahravka.spec.ts: a checked song with a video and no notes
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, views)
		VALUES (990012, 'Anička z videa', 'Tester', ?, 1, 0, 'https://www.youtube.com/watch?v=ccccccccccc', '2026-12-30', '2026-12-30', '1. Anička, dušička', 0)`).run(tester);
	d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(990012, 'Anička z videa', 'Tester', '1. Anička, dušička');
}
// mazanie.spec.ts: tester's song made in Partsheet, to be deleted
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, views)
		VALUES (990010, 'Na vymazanie', 'Tester', ?, 1, 0, '2026-12-14', '2026-12-14', '1. Riadok na vymazanie', 0)`).run(tester);
	d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(990010, 'Na vymazanie', 'Tester', '1. Riadok na vymazanie');
	// and one of tester's songs from spevnik.mustangy.sk, which Partsheet does not delete; carries a non-YouTube link as real songs do
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, views)
		VALUES (89999, 'Zo starého spevníka', 'Tester', ?, 1, 0, 'http://www.mladeznickyspevnik.sk/song/show?songId=78', '2026-12-14', '2026-12-14', '1. Starý riadok', 0)`).run(tester);
}
// premietanie.spec.ts: a songbook with a song that has a repeated refrain, an interlude and a bridge
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const first = ['Intro: C G Am F', '', '1. C          G', 'Prvá sloha ide takto', 'Am         F', 'a má aj druhý riadok', '', '®: C       G', 'Toto je refrén piesne',
		'Am      F', 'spievame ho všetci', '', '2. Druhá sloha ide inak', 'aj ona má druhý riadok', '®:', '', 'Medzihra: C G', '', 'B: Toto je bridge', 'len raz za pieseň', '®:'].join('\n');
	for (const [id, title, content] of [[990020, 'Premietaná', first], [990021, 'Záverečná', '1. Posledná pieseň omše\nmá jednu slohu']] as const) {
		d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, views)
			VALUES (?, ?, 'Tester', ?, 1, 0, '2026-12-15', '2026-12-15', ?, 0)`).run(id, title, tester, content);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, title, 'Tester', lyricsOf(content));
	}
	d.prepare(`INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count)
		VALUES (9901, 'Omša na skúšku', '', ?, 1, '2026-12-15', '2026-12-15', '1-Omša', '1-990020,1-990021,', 2)`).run(tester);
	// riadky.spec.ts: a songbook of the old site with none of its songs here
	d.prepare(`INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count)
		VALUES (77, 'Cudzí spevník', '', ?, 1, '2026-12-15', '2026-12-15', '1-', '1-55501,1-55502,', 2)`).run(tester);
}
// program.spec.ts: songs for every place of a Mass and of an evening of worship, each sorted by a person, and one saved
// programme for offline.spec.ts, an evening three days from now with a hymn and prayers
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const kam = (z: object) => ({ ord: null, casti: [], obdobia: [], temy: [], chvaly: [], zivost: 3, adoracia: false, poznamka: '', kto: 'tester', kedy: '2026-12-16 10:00:00', ...z });
	const l: [number, string, string, string, object][] = [
		[990101, 'Príď k nám, Duchu', 'D', 'Príď k nám, Duchu, obnov tvár zeme', { casti: ['vstup'], obdobia: ['duch'], temy: ['duch'], zivost: 4 }],
		[990102, 'Vchádzame s radosťou', 'G', 'Vchádzame s radosťou do tvojho domu', { casti: ['vstup', 'zaver'], temy: ['radost'], chvaly: ['otvorenie'], zivost: 4 }],
		[990103, 'Pane, zmiluj sa zo skúšky', 'Am', 'Pane, zmiluj sa. Kriste, zmiluj sa.', { ord: 'kyrie' }],
		[990104, 'Glória zo skúšky', 'G', 'Glória, glória, spieva nebo aj zem', { ord: 'gloria' }],
		[990105, 'Aleluja zo skúšky', 'C', 'Aleluja, aleluja, aleluja', { ord: 'aleluja' }],
		[990106, 'Svätý zo skúšky', 'D', 'Svätý, svätý, svätý Pán Boh všetkých svetov. Plné sú nebesia i zem tvojej slávy. Hosana na výsostiach. Požehnaný, ktorý prichádza v mene Pánovom. Hosana na výsostiach.', { ord: 'svaty' }],
		[990107, 'Baránok zo skúšky', 'Em', 'Baránok Boží, ty snímaš hriechy sveta, zmiluj sa nad nami. Baránok Boží, ty snímaš hriechy sveta, daruj nám pokoj.', { ord: 'baranok' }],
		[990108, 'Prijmi naše dary', 'F', 'Prijmi naše dary, chlieb a víno', { casti: ['obetovanie'], temy: ['obeta'], zivost: 2 }],
		[990109, 'Chlieb života', 'D', 'Ty si chlieb života pre nás', { casti: ['prijimanie'], temy: ['eucharistia'], chvaly: ['poklona'], adoracia: true, zivost: 2 }],
		[990110, 'Zostaň so mnou', 'G', 'Zostaň so mnou, keď sa zvečerieva', { casti: ['prijimanie', 'podakovanie'], temy: ['dovera'], chvaly: ['odovzdanie'], adoracia: true, zivost: 2 }],
		[990111, 'Ďakujem ti, Pane', 'C', 'Ďakujem ti, Pane, za tento deň', { casti: ['podakovanie'], temy: ['vdaka'], chvaly: ['vdaka'] }],
		[990112, 'Idem do sveta', 'A', 'Idem do sveta s tvojím slovom', { casti: ['zaver'], temy: ['poslanie'], chvaly: ['poslanie'], zivost: 4 }],
		[990113, 'Klaniam sa ti', 'E', 'Klaniam sa ti v tichu svojho srdca', { casti: ['prijimanie'], temy: ['eucharistia'], chvaly: ['poklona'], adoracia: true, zivost: 2 }],
		// a third above the song to the Holy Spirit: the second one played after it moves to another key
		[990114, 'Duchu Svätý, veď nás', 'C', 'Duchu Svätý, veď nás svojou cestou', { casti: ['prijimanie'], temy: ['duch'], chvaly: ['duch'] }],
		[990115, 'Spievam tvojmu menu', 'E', 'Spievam tvojmu menu každé ráno', { casti: ['vstup'], temy: ['chvala'], chvaly: ['chvala'], zivost: 4 }],
		[990116, 'Nech znie tvoja chvála', 'E', 'Nech znie tvoja chvála po celej zemi', { casti: ['vstup'], temy: ['chvala'], chvaly: ['chvala'], zivost: 4 }],
		[990117, 'Noc v Betleheme', 'G', 'V tichej noci v Betleheme leží dieťa', { casti: ['vstup', 'prijimanie', 'zaver'], obdobia: ['vianoce'], temy: ['narodenie'], zivost: 4 }],
		[990118, 'Vypočuj nás, Pane', 'D', 'Vypočuj nás, Pane, keď voláme', { temy: ['modlitba'], chvaly: ['prosba'], zivost: 2 }],
		[990119, 'Matka naša, oroduj', 'G', 'Matka naša, oroduj za nás', { temy: ['maria'], chvaly: ['maria'], zivost: 2 }],
		// priprava.spec.ts: liturgical songs of another author, so there is a kind to choose
		[990120, 'Svätý od Jána', 'G', 'Svätý, svätý, svätý Pán Boh všetkých svetov. Plné sú nebesia i zem tvojej slávy. Hosana na výsostiach. Požehnaný, ktorý prichádza v mene Pánovom. Hosana na výsostiach.', { ord: 'svaty', zivost: 4 }],
		[990121, 'Otče náš od Jána', 'G', 'Otče náš, ktorý si na nebesiach, posväť sa meno tvoje, príď kráľovstvo tvoje', { ord: 'otcenas', zivost: 2 }]
	];
	const autor = (id: number) => (id > 990119 ? 'Ján Skúšobný' : 'Zbor na skúšku');
	for (const [id, title, chord, words] of l) {
		d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, views)
			VALUES (?, ?, ?, ?, 1, 0, '2026-12-16', '2026-12-16', ?, 0)`).run(id, title, autor(id), tester, `${chord}\n1. ${words}`);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, title, autor(id), `1. ${words}`);
	}
	fs.writeFileSync(path.join(dir, 'zaradenie.json'), JSON.stringify(Object.fromEntries(l.map(([id, , , , z]) => [id, kam(z)]))));
	d.prepare(`INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count)
		VALUES (9902, 'Chvály bez signálu', '', ?, 1, '2026-12-16', '2026-12-16', '1-Otvorenie,2-Poklona', '1-990102,2-990113,', 2)`).run(tester);
	const den = new Date(Date.now() + 3 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
	fs.writeFileSync(path.join(dir, 'programy.json'), JSON.stringify({ 9902: { typ: 'vecerne', den, druh: 'mladeznicke', dlzka: 60, tema: '', meno: 'Chvály bez signálu', polozky: [
		{ miesto: 'otvorenie', nazov: 'Otvorenie', druh: 'piesen', id: 990102, t: 'Vchádzame s radosťou', a: 'Zbor na skúšku', min: 4 },
		{ miesto: 'duch_modlitba', nazov: 'Modlitba', druh: 'modlitba', modlitba: 'duch', t: 'Príď, Duchu Svätý', min: 1 },
		{ miesto: 'poklona', nazov: 'Poklona', druh: 'piesen', id: 990113, t: 'Klaniam sa ti', a: 'Zbor na skúšku', min: 5 },
		{ miesto: 'ticho1', nazov: 'Ticho', druh: 'ticho', t: '3 minúty ticha', min: 3 },
		{ miesto: 'pridane1', nazov: 'Pieseň', druh: 'jks', id: -317, t: 'Ctíme túto Sviatosť slávnu', a: 'JKS 317', min: 4 }
	] } }));
}
// taby.spec.ts: the tune of 990020
fs.writeFileSync(path.join(dir, 'song-notes.json'), JSON.stringify({ 990020: { by: 'Tester', at: '2026-12-30 10:00:00', source: 'Napísané v editore',
	abc: 'X:1\nT:Premietaná\nM:2/4\nL:1/8\nK:C\n"C"c2 c2|c4|"G"d2 d2|d4|"C"e4|c4|]\nw: A- nič- ka du- šič- ka moja\n' } }));
// a songbook and a programme need a community: tester has one, so the editors have it picked (program.spec.ts); the
// songbooks made above stay without a place
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	fs.writeFileSync(path.join(dir, 'spolocenstva.json'), JSON.stringify({
		spolocenstva: [{ id: 1, meno: 'Zbor na skúšku', popis: '', clenovia: [{ id: tester, spravca: true }], pozvanka: 'skusobnapozvanka', vytvoril: tester, kedy: '2026-12-17 10:00:00' }],
		miesta: [], spevniky: { 9902: { spolocenstvo: 1, miesto: null } }
	}));
}
// slovo.spec.ts: a Bible of a few made-up verses and made-up readings for every day (the real texts are not in git, and the
// app under test asks no other site for them)
{
	for (const [subor, meno, na] of [['biblia.sqlite', 'Prvý preklad', ''], ['biblia-skus.sqlite', 'Druhý preklad', 'inak: ']] as const) {
	const b = new DatabaseSync(path.join(dir, subor));
	b.exec(`BEGIN;${SCHEMA}`);
	b.prepare('INSERT INTO preklad (meno) VALUES (?)').run(meno);
	const vers = b.prepare('INSERT INTO vers (kniha, kap, vers, pism, odsek, nadpis, text) VALUES (?, ?, ?, ?, ?, ?, ?)');
	const daj = (zn: string, kap: number, v: number, text: string, nadpis = '') => vers.run(KNIHY.find((k) => k.zn === zn)!.cislo, kap, v, '', nadpis ? 1 : 0, nadpis, na + text);
	for (let v = 1; v <= 20; v++) daj('Jn', 3, v, v === 16 ? 'Skúšobný verš o svetle, ktoré svieti každému.' : `Toto je ${v}. verš skúšobnej kapitoly.`, v === 1 ? 'Rozhovor v noci' : v === 14 ? 'O svetle' : '');
	for (let v = 1; v <= 6; v++) daj('Ž', 23, v, `Prvý riadok ${v}. verša,\ndruhý riadok ${v}. verša.`, v === 1 ? 'Skúšobný žalm' : '');
	daj('Gn', 1, 1, 'Na začiatku skúšky bolo svetlo.', 'Začiatok');
	b.exec("INSERT INTO vers_fts (vers_fts) VALUES ('rebuild'); COMMIT;");
	b.close();
	}
	const proza = (...l: string[]) => l.map((t) => ({ proza: true, r: [{ t }] })), slohy = (...l: string[][]) => l.map((r) => ({ r: r.map((t) => ({ t })) }));
	const dlhy = Array.from({ length: 9 }, (_, i) => `Toto je ${['prvá', 'druhá', 'tretia', 'štvrtá', 'piata', 'šiesta', 'siedma', 'ôsma', 'deviata'][i]} veta skúšobného čítania o ceste domov.`).join(' ');
	const citania = JSON.stringify([{ meno: 'Skúšobný deň', l: [
		{ co: 'citanie', nadpis: 'Čítanie z Knihy proroka Izaiáša', odkaz: 'Iz 60, 1-6', veta: 'Svetlo svieti nad mestom', odseky: proza(dlhy) },
		{ co: 'zalm', nadpis: 'Responzóriový žalm', odkaz: 'Ž 23, 1-3. 4', veta: '', refren: 'Pane, veď nás svojou cestou.', odseky: slohy(['Prvý riadok prvej strofy,', 'druhý riadok prvej strofy.'], ['Prvý riadok druhej strofy,', 'druhý riadok druhej strofy.']) },
		{ co: 'citanie', nadpis: 'Čítanie z Prvého listu Korinťanom', odkaz: '1 Kor 12, 3-7', veta: 'Rozličné dary, jeden dom', odseky: proza('Krátke druhé čítanie zo skúšky.') },
		{ co: 'evanjelium', nadpis: 'Čítanie zo svätého Evanjelia podľa Jána', odkaz: 'Jn 3, 14-17', veta: 'Svetlo prišlo na svet', vers: 'Aleluja, aleluja. Skúšobný verš pred evanjeliom. Aleluja.', odseky: proza('V tom čase prišiel človek po ceste.', 'Potom odišiel domov.') },
		{ co: 'evanjelium', nadpis: 'Čítanie zo svätého Evanjelia podľa Jána', odkaz: 'Jn 3, 14-15', veta: 'Svetlo prišlo na svet', alebo: true, odseky: proza('V tom čase prišiel človek.') }
	] }]);
	// Christmas has more Masses, each with its own readings (priprava.spec.ts)
	const omsa = (meno: string, prve: string, zalm: string, evanjelium: string, o: string) => ({ meno, l: [
		{ co: 'citanie', nadpis: 'Čítanie z Knihy proroka Izaiáša', odkaz: prve, veta: 'Čítanie tejto omše', odseky: proza('Krátke prvé čítanie zo skúšky.') },
		{ co: 'zalm', nadpis: 'Responzóriový žalm', odkaz: zalm, veta: '', refren: 'Refrén tejto omše.', odseky: slohy(['Prvý riadok,', 'druhý riadok.']) },
		{ co: 'evanjelium', nadpis: 'Čítanie zo svätého Evanjelia podľa Lukáša', odkaz: evanjelium, veta: o, odseky: proza(`${o}. ${o}.`) }
	] });
	const vianoce = JSON.stringify([omsa('Omša v noci', 'Iz 9, 1-6', 'Ž 96, 1-3', 'Lk 2, 1-14', 'Neboj sa, dôveruj'), omsa('Omša cez deň', 'Iz 52, 7-10', 'Ž 98, 1-6', 'Lk 2, 15-20', 'Pán ťa posiela, choď do sveta')]);
	fs.mkdirSync(path.join(dir, 'citania'));
	for (let i = -70; i < 450; i++) {
		const d = new Date(Date.now() + i * 864e5).toISOString().slice(0, 10);
		fs.writeFileSync(path.join(dir, 'citania', `${d}.json`), d.endsWith('-12-25') ? vianoce : citania);
	}
}
// offline.spec.ts: enough songs that the phone downloads the songbook in more than one part; kniznica.spec.ts: a library longer than its first rows
if (specs.includes('offline.spec.ts') || specs.includes('kniznica.spec.ts')) {
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const song = d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, views)
		VALUES (?, ?, 'Dlhý spevník', ?, 1, 0, '2026-12-24', '2026-12-24', ?, 0)`);
	for (let i = 1; i <= 150; i++) {
		song.run(991000 + i, `Pieseň do počtu ${i}`, tester, `G\n1. Riadok do počtu ${i}`);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(991000 + i, `Pieseň do počtu ${i}`, 'Dlhý spevník', `1. Riadok do počtu ${i}`);
	}
}
// zoznam.spec.ts: the catalogue beside the songbook, with a finished song, one druhy may check (its video is set), a disputed
// one, one in the plan and enough others for a second page
{
	const druhy = (d.prepare("SELECT id FROM users WHERE username = 'druhy'").get() as { id: number }).id;
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, views)
		VALUES (990030, 'Čaká na kontrolu', 'Zbor zo zoznamu', ?, 1, 1, 'https://www.youtube.com/watch?v=zoznam00002', '2026-12-22', '2026-12-22', '1. Čaká na kontrolu', 0)`).run(druhy);
	d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(990030, 'Čaká na kontrolu', 'Zbor zo zoznamu', '1. Čaká na kontrolu');
	const riadok = (n: number, title: string, o: object = {}) => ({ key: `sp:zoznam${n}:${n}`, pozicia: n, title, artist: 'Zbor zo zoznamu', spotifyId: `zoznam${n}`, inSpotify: true, ...o });
	const z = otvorZoznam(path.join(dir, 'zoznam.sqlite'));
	naplnKatalog(z, [
		riadok(1, 'Ruty šuty', { piesen: 84, ytId: 'zoznam00001' }), riadok(2, 'Čaká na kontrolu', { ytId: 'zoznam00002' }), riadok(3, 'Rapová modlitba', { zaklad: 'edge', poznamka: 'Rap, akordy nemajú zmysel.' }),
		riadok(4, 'Pieseň z plánu', { zaklad: 'plan', ytId: 'zoznam00004' }), riadok(5, 'Bez nahrávky'), riadok(6, 'Len na YouTube', { key: 'yt:zoznam00006', pozicia: null, spotifyId: null, inSpotify: false, ytId: 'zoznam00006' }),
		...Array.from({ length: 60 }, (_, i) => riadok(i + 10, `Ďalšia pieseň ${i + 1}`))
	], d.prepare('SELECT id, title, artist, youtube FROM songs').all() as Piesen[]);
	z.close();
}
d.exec("COMMIT");
d.close();
// sessions for tester and for another person, signed with this database's secret as lib/server/auth.ts signs one
const secret = crypto.randomBytes(32);
fs.writeFileSync(path.join(dir, 'session-secret'), secret.toString('hex'), { mode: 0o600 });
const session = (username: string) => {
	const payload = `${Buffer.from(username).toString('base64url')}.${Math.floor(Date.now() / 1000) + 3600}`;
	return `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
};

const port = await new Promise<number>((resolve) => {
	const s = net.createServer().listen(0, '127.0.0.1', () => {
		const a = s.address();
		s.close(() => resolve(typeof a === 'object' && a ? a.port : 0));
	});
});
const base = `http://127.0.0.1:${port}`;
// stands in for spevnik-audio on asus: reads every photo as the same songbook page (import.spec.ts), takes no recording
// for the import; for the notes editor it hears one short tune (nahravka.spec.ts), and nothing in the video of 990002
const TUNE = { notes: [72, 72, 72, 74, 74, 74, 76, 74, 72, 71, 69, 67].map((p, i) => { const s = 2 + (Math.floor(i / 3) * 4 + (i % 3)) * 0.6; return [s, s + (i % 3 === 2 ? 1.15 : 0.55), p - 0.2]; }),
	beats: Array.from({ length: 24 }, (_, i) => 0.2 + i * 0.6), tempo: 100, key: 'C', chords: [[2, 4.4, 'C'], [4.4, 6.8, 'G'], [6.8, 9.2, 'C'], [9.2, 11.6, 'G']],
	words: ['Anička', 'dušička', 'nekašli', 'nekašli'].map((w, i) => [2 + i * 2.4, 4 + i * 2.4, w, 0.9]) };
const asked = new Map<string, number>();
const audio = http.createServer((req, res) => {
	const parts: Buffer[] = [];
	req.on('data', (b: Buffer) => parts.push(b)).on('end', () => {
		const job = /^\/jobs\/([0-9a-f]{32})$/.exec(req.url ?? '')?.[1];
		const sent = req.url === '/jobs' ? (JSON.parse(Buffer.concat(parts).toString() || '{}') as { url?: string; melody?: boolean }) : {};
		if (job || sent.melody) {
			const times = job ? (asked.get(job) ?? 0) + 1 : 0;
			if (job) asked.set(job, times);
			res.writeHead(job ? 200 : 202, { 'content-type': 'application/json' });
			res.end(JSON.stringify(!job ? { id: (sent.url!.includes('aaaaaaaaaaa') ? 'a' : 'b').repeat(32) }
				: times < 2 ? { state: 'running', step: 2, total: 6, label: 'Oddeľujem spev od sprievodu' }
				: { state: 'done', result: { chordpro: '', melody: job.startsWith('a') ? { ...TUNE, notes: [] } : TUNE } }));
			return;
		}
		const photo = req.url === '/fotka' && req.headers['content-type'] === 'image/jpeg';
		res.writeHead(photo ? 200 : 503, { 'content-type': 'application/json' });
		res.end(JSON.stringify(photo ? { text: '# Ranná z fotky\nAutor: Ján Novák\nCapo 2\n\n[G]Ráno ťa chvá[C]lim,\nve[G]čer ti spievam.\n\nR: [Em]Ty si môj [D]Pán,\nty si môj [dom?].' } : { error: 'skúšobná služba nahrávky nečíta' }));
	});
});
const audioPort = await new Promise<number>((resolve) => audio.listen(0, '127.0.0.1', () => resolve((audio.address() as net.AddressInfo).port)));
const server = spawn(process.execPath, ['serve.js'], {
	cwd: web,
	// the real recordings service and the old site for passwords stay out of it
	env: { ...process.env, PARTSHEET_DB: db, PORT: String(port), HOST: '127.0.0.1', ORIGIN: base, PARTSHEET_AUDIO_URL: `http://127.0.0.1:${audioPort}`, SPEVNIK_URL: 'http://127.0.0.1:9', PARTSHEET_CITANIA: 'nie' },
	stdio: ['ignore', 'ignore', 'inherit']
});
let failed = 0;
try {
	for (let i = 0; ; i++) {
		if (await fetch(base, { redirect: 'manual' }).then(() => true, () => false)) break;
		if (i > 100) throw new Error('the app did not start');
		await new Promise((r) => setTimeout(r, 100));
	}
	for (const spec of specs) {
		// not spawnSync: the stand-in service answers from this process
		const status = await new Promise<number | null>((done) => spawn(process.execPath, [path.join(import.meta.dirname, spec)], { stdio: 'inherit', env: { ...process.env, PS_BASE: base, PS_COOKIE: session('tester'), PS_COOKIE_DRUHY: session('druhy'), PS_OUT: out } }).on('close', done));
		console.log(`${status === 0 ? 'ok  ' : 'FAIL'} ${spec}`);
		if (status !== 0) failed++;
	}
} finally {
	server.kill();
	audio.close();
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
