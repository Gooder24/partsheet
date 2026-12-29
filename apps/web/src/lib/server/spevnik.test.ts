import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { skusobnaDb } from './skusobna.ts';

// a songbook with keys, a programme, book sources, notes and a private song
const { dir, file } = skusobnaDb(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna Malá', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
	INSERT INTO tags (id, name) VALUES (1, 'omša');
	INSERT INTO instruments (id, name) VALUES (1, 'Guitar');
	INSERT INTO songs (id, title, artist, category_id, owner_id, public, difficulty, created, modified, content, views) VALUES
		(1, 'Prvá', 'Zbor', 1, 3, 1, 'easy', '2026-11-01', '2026-11-01', 'G   C\nSláva Bohu', 30),
		(2, 'Druhá', NULL, 1, 2, 1, NULL, '2026-11-02', '2026-11-02', 'D   A\nPríď k nám', 20),
		(3, 'Súkromná', NULL, 1, 2, 0, NULL, '2026-11-03', '2026-11-03', 'Em\nTajná', 10),
		(12, 'Tretia', NULL, 1, 3, 1, NULL, '2026-11-04', '2026-11-04', 'C\nTretia', 5);
	INSERT INTO song_tags VALUES (1, 1);
	INSERT INTO song_instruments VALUES (1, 1);
	INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count) VALUES
		(5, 'Tábor', ' v lete ', 2, 1, '2026-11-01', '2026-11-05', '1-Ráno,2-Večer', '1-2,1-1,2-12,2-2,', 4),
		(6, 'Omša', '', 3, 1, '2026-12-01', '2026-12-01', '1-Vstup', '1-1,', 1);
	INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics_of(content) FROM songs;`);
const json = (name: string, data: unknown) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(data));
json('song-notes', { 2: { abc: 'X:1\nQ:1/4=144\nK:D\nD|', by: 'b', at: '2026-11-01', source: 'z ucha' } });
json('songbook-keys', { 5: { 1: 'A' } });
json('song-sources', { 1: [{ source: 'Kniha', title: 'Prvá', artist: null, capo: 0, content: 'G\nSláva', by: 'k', at: '' }] });
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
json('programy', { 6: { typ: 'vecerne', den: today, druh: 'mladeznicke', dlzka: 60, tema: '', meno: 'Omša', polozky: [{ miesto: 'otvorenie', nazov: 'Otvorenie', druh: 'piesen', id: 1, t: 'Prvá', a: '', min: 4 }] } });
json('spolocenstva', { spolocenstva: [{ id: 1, meno: 'Zbor', popis: '', clenovia: [{ id: 3, spravca: true }], pozvanka: 'x', vytvoril: 3, kedy: '' }], miesta: [], spevniky: { 5: { spolocenstvo: 1, miesto: null } } });

const { state, wholeSongs } = await import('./spevnik.ts');
const { pageOf, libraryOf, searchOf, songbookOf } = await import('#lib/spevnik.ts');
const { libraryPage, searchIndex } = await import('./songs.ts');
const loads = {
	song: (await import('../../routes/[mode=song]/song/[id=id]/+page.server.ts')).load,
	manager: (await import('../../routes/manager/+page.server.ts')).load,
	book: (await import('../../routes/manager/[id=id]/+page.server.ts')).load,
	print: (await import('../../routes/manager/[id=id]/tlac/+page.server.ts')).load,
	settings: (await import('../../routes/nastavenia/+page.server.ts')).load
};

const boris = { id: 3, username: 'boris', name: 'Boris', admin: false };
const anna = { id: 2, username: 'anna', name: 'Anna Malá', admin: false };
/** The songbook as it comes to the phone: through JSON. */
const phone = () => {
	const s = state(null, null);
	const { frame, songs } = JSON.parse(JSON.stringify({ frame: s.frame, songs: wholeSongs(s.songs!.map(([id]) => id)).map(({ lyrics, ...s }) => s) }));
	return songbookOf(songs, frame);
};
const server = async (load: (e: never) => unknown, address: string, user: typeof boris | null) => {
	const url = new URL(address, 'https://x');
	const e = { url, params: { mode: url.pathname.split('/')[1], id: Number(/\d+/.exec(url.pathname)?.[0]) }, locals: { user }, setHeaders: () => {}, cookies: { get: () => undefined } };
	return JSON.parse(JSON.stringify(await load(e as never)));
};

describe('Spevník v telefóne', () => {
	it('makes every page with the same data as the server', async () => {
		const s = phone();
		const pages: [keyof typeof loads, string][] = [
			['song', '/chords/song/1'], ['song', '/lyrics/song/2'], ['song', '/chords/song/12'], ['song', '/chords/song/1?spevnik=5'], ['song', '/chords/song/12?spevnik=6'], ['song', '/notes/song/2?spevnik=5'],
			['manager', '/manager'], ['book', '/manager/5'], ['book', '/manager/6'], ['print', '/manager/5/tlac?mod=chords'], ['print', '/manager/5/tlac?mod=lyrics&poradie=spevnik'], ['print', '/manager/6/tlac?mod=chords'], ['print', '/manager/6/tlac?mod=lyrics&co=piesne'],
			['settings', '/nastavenia?od=lyrics']
		];
		for (const user of [null, boris]) {
			const me = JSON.parse(JSON.stringify(state(user, null).me));
			for (const [load, address] of pages) {
				const made = pageOf(s, me, new URL(address, 'https://x'));
				expect(JSON.parse(JSON.stringify(made?.data)), `${address} ${user?.name}`).toEqual(await server(loads[load], address, user));
			}
		}
	});

	it('searches and filters as the server does', () => {
		const s = phone();
		for (const q of ['', '?q=slava', '?q=pr', '?q=a', '?tag=om%C5%A1a', '?tag=chv%C3%A1ly', '?druh=liturgicke', '?druh=piesne&q=pr', '?tempo=rychle', '?nastroj=Guitar&q=bohu', '?q=nic']) {
			const url = new URL(`/chords${q}`, 'https://x');
			expect(JSON.parse(JSON.stringify(libraryOf(s, url))), q).toEqual(JSON.parse(JSON.stringify(libraryPage(url, null))));
		}
		expect(JSON.parse(JSON.stringify(searchOf(s)))).toEqual(JSON.parse(JSON.stringify(searchIndex(null))));
	});

	it('never brings a private song and says who sees one', () => {
		expect(JSON.stringify([state(anna, null), wholeSongs(), wholeSongs([3])])).not.toMatch(/Súkromná|Tajná/);
		expect(pageOf(phone(), null, new URL('https://x/chords/song/3'))).toBeNull();
		expect([null, boris, anna].map((u) => state(u, null).me?.seesPrivate)).toEqual([undefined, false, true]);
	});

	it('is short while nothing changed, and names only the changed song after an edit', () => {
		const a = state(null, null);
		expect(state(null, a.v)).toEqual({ v: a.v, me: null });
		json('songbook-keys', { 5: { 1: 'H' } });
		const b = state(null, a.v);
		expect(b.v).not.toBe(a.v);
		expect(b.songs).toEqual(a.songs);
		const w = new DatabaseSync(file);
		w.exec("UPDATE songs SET title = 'Druhá inak', modified = '2026-12-24' WHERE id = 2");
		w.close();
		const c = state(null, b.v);
		expect(c.songs!.filter(([id, v]) => b.songs!.find(([i]) => i === id)![1] !== v).map(([id]) => id)).toEqual([2]);
	});
});
