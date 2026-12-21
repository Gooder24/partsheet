// Photos of a songbook end to end: what the reader answers becomes drafts with chords over the words.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-photo-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec("INSERT INTO categories (id, name) VALUES (1, 'Duchovné'); INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '')");
db.close();
process.env.PARTSHEET_DB = file;

// stands in for spevnik-audio: the photo's bytes say what it answers
const ANSWERS: Record<string, [number, object]> = {
	left: [200, { text: '# Ranná\nAutor: Ján Novák / Eva Malá\nCapo 2\n\n[G]Ráno ťa chvá[C]lim,\nve[G]čer ti spievam.\n\nR: [Em]Ty si môj [Bb]Pán,\n[G/F#]Ty si môj [G]dom[ov?].\n---\n# Večerná\n\n[Am]Slnko už [F]zapadá' }],
	left2: [200, { text: '# Poludňajšia\n\n[D]Na poludnie [A]svieti slnko\n---\n# Nočná\n\n[Em]Tichá noc nad [C]krajinou' }],
	right: [200, { text: '# (pokračovanie)\n\n[C]hviezdy sa [G]budia\n---\n# Posledná\n\n[D]Na konci [A]dňa' }],
	rest: [200, { text: '# (pokračovanie)\n\n[E]zvyšok inej [A]piesne' }],
	blank: [200, { text: '' }],
	full: [429, { error: 'Dnes sa už prečítalo 150 fotiek, viac sa dá zajtra.' }]
};
const server = http.createServer(async (req, res) => {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	const [code, body] = ANSWERS[Buffer.concat(chunks).toString()]!;
	res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
});
beforeAll(async () => {
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	const a = server.address();
	process.env.PARTSHEET_AUDIO_URL = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
});
afterAll(() => {
	server.close();
	fs.rmSync(dir, { recursive: true, force: true });
});
const { runImport } = await import('./run.ts');
const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };
const photos = (...names: string[]) => names.map((n) => new File([n], n === 'rest' ? 'rest - a$&.jpg' : `${n}.jpg`, { type: 'image/jpeg' }));
const run = async (files: File[], artist = '') => {
	const out = [];
	for await (const e of runImport(anna, { mode: 'photo', files, artist }, { private: false, youtube: false })) if (e.status !== 'progress') out.push(e);
	return out;
};
const songs = () => {
	const d = new DatabaseSync(file);
	try {
		return d.prepare('SELECT title, artist, capo, needs_review, content FROM songs ORDER BY id').all();
	} finally {
		d.close();
	}
};

it('saves the songs of photos, one that goes on to the next photo as one', async () => {
	const events = await run(photos('left', 'right'), 'Zbor na skúšku');
	expect(events.filter((e) => e.status === 'saved').map((e) => e.title)).toEqual(['Ranná', 'Večerná', 'Posledná']);
	expect(events).toContainEqual({ status: 'info', label: '(1/3) Ranná: skontroluj slová, ktoré nie sú isté: ov' });
	const [morning, evening] = songs();
	expect(morning).toMatchObject({ artist: 'Zbor na skúšku', capo: 2, needs_review: 1 });
	expect(morning!.content).toMatchInlineSnapshot(`
		"Autor: Ján Novák / Eva Malá

		G           C
		Ráno ťa chválim,
		  G
		večer ti spievam.

		   Em        B
		®: Ty si môj Pán,
		G/F#      G
		Ty si môj dom[ov?]."
	`);
	expect(evening!.content).toMatchInlineSnapshot(`
		"Am       F
		Slnko už zapadá

		C          G
		hviezdy sa budia"
	`);
});
it('says which photo gave nothing and why, and reads the others', async () => {
	const events = await run(photos('blank', 'full'));
	expect(events).toEqual([
		{ status: 'error', error: 'Fotka 1 (blank.jpg): Na fotke nie je pieseň s textom.' },
		{ status: 'error', error: 'Fotka 2 (full.jpg): Dnes sa už prečítalo 150 fotiek, viac sa dá zajtra.' },
		{ status: 'complete', saved: 0 }
	]);
});

it('keeps a song that begins on a photo it could not read apart from the song before', async () => {
	const events = await run(photos('left2', 'blank', 'rest'), 'Iný zbor');
	expect(events.filter((e) => e.status === 'saved').map((e) => e.title)).toEqual(['Poludňajšia', 'Nočná', 'Pokračovanie (rest a$&)']);
	expect(events).toContainEqual({ status: 'info', label: 'Fotka 3 (rest - a$&.jpg) sa začína uprostred piesne a jej začiatok sa neprečítal. Uloží sa zvlášť ako Pokračovanie.' });
	expect(songs().find((s) => s.title === 'Nočná' && s.artist === 'Iný zbor')!.content).not.toContain('zvyšok');
});
