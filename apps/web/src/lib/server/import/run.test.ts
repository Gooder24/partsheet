// A text import end to end on a database with the real schema: songs land as drafts of whoever imported them,
// a song already in the songbook is not saved twice but gets chords it lacks, tags and notes come along only when
// the songbook knows the tag and the bars fit, a broken input says why.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-import-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné'), (9, 'Ľudovky');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
	INSERT INTO tag_groups (id, slug, name, color, position) VALUES (1, 'nalada', 'Nálada', '#000', 1);
	INSERT INTO tags (id, name, group_id) VALUES (1, 'radostná', 1), (2, 'pokojná', 1);
	INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
		(1, 'Ty si môj Pán', 'Godzone', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'G\nla', 'la', 0),
		(2, 'Bez akordov', 'Kapucíni', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'Prvý riadok\nDruhý riadok', 'Prvý riadok Druhý riadok', 0);
	INSERT INTO song_tags (song_id, tag_id) VALUES (2, 2);`);
db.close();
process.env.PARTSHEET_DB = file;
const { runImport } = await import('./run.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };
const boris = { id: 3, username: 'boris', name: 'Boris', admin: false };
const quiet = { private: false, youtube: false };
const query = (sql: string, ...a: (string | number)[]) => {
	const d = new DatabaseSync(file);
	try {
		return d.prepare(sql).all(...a);
	} finally {
		d.close();
	}
};
const notes = () => {
	const f = path.join(dir, 'song-notes.json');
	return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
};
const run = async (...a: Parameters<typeof runImport>) => {
	const out = [];
	for await (const e of runImport(...a)) out.push(e);
	return out;
};
const rows = () => {
	const d = new DatabaseSync(file);
	try {
		return d.prepare('SELECT id, title, artist, owner_id, public, needs_review, capo, content FROM songs WHERE id > 900000 ORDER BY id').all();
	} finally {
		d.close();
	}
};

describe('a text import', () => {
	it('saves each song of a paste as a draft, skips one the songbook has', async () => {
		const text = '# Prvá pieseň\nAutor A\nCapo 2\nC        G\nPrvý riadok textu\n---\n# Ty si môj Pán\nGodzone\nG D\nTy si môj Pán\n---\n# Druhá\nAutor B\n[Am]Druhý [F]riadok';
		const events = await run(anna, { mode: 'text', text }, { private: false, youtube: false });
		expect(events.filter((e) => e.status === 'saved').map((e) => 'title' in e && e.title)).toEqual(['Prvá pieseň', 'Druhá']);
		expect(events).toContainEqual({ status: 'duplicate', id: 1, title: 'Ty si môj Pán' });
		expect(events.at(-1)).toEqual({ status: 'complete', saved: 2 });
		expect(rows()).toMatchObject([
			{ title: 'Prvá pieseň', artist: 'Autor A', owner_id: 2, public: 1, needs_review: 1, capo: 2, content: 'C        G\nPrvý riadok textu' },
			{ title: 'Druhá', artist: 'Autor B', owner_id: 2, public: 1, needs_review: 1, capo: 0, content: 'Am    F\nDruhý riadok' }
		]);
		// the overlay keeps them through the weekly sync
		expect(JSON.parse(fs.readFileSync(path.join(dir, 'local-songs.json'), 'utf8')).map((e: { title: string }) => e.title)).toEqual(['Prvá pieseň', 'Druhá']);
	});
	it('keeps the capo of one song pasted without a separator', async () => {
		const text = '# Popoluška\nInterpret: Kapucíni & Stanley\nCapo 2\n\nG        C\nPopoluška v kúte plačká\nG        C\nslané perly ukrýva';
		await run(anna, { mode: 'text', text }, { private: false, youtube: false });
		expect(rows().at(-1)).toMatchObject({ title: 'Popoluška', artist: 'Kapucíni & Stanley', capo: 2 });
	});
	it('keeps a private import to its owner', async () => {
		await run(anna, { mode: 'text', text: '# Tretia\nTretia\nCm\nTichý riadok' }, { private: true, youtube: false });
		expect(rows().at(-1)).toMatchObject({ title: 'Tretia', artist: null, public: 0, needs_review: 1 });
	});
	it('says what is wrong instead of saving nothing quietly', async () => {
		expect(await run(anna, { mode: 'text', text: '   ' }, { private: false, youtube: false })).toEqual([{ status: 'error', error: 'Prázdny text.' }, { status: 'complete', saved: 0 }]);
		expect((await run(anna, { mode: 'link', urls: ['ftp://x'] }, { private: false, youtube: false }))[0]).toEqual({ status: 'error', error: 'Neplatný odkaz: ftp://x' });
		const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'spevnik.pdf');
		expect((await run(anna, { mode: 'file', file: pdf }, { private: false, youtube: false }))[0]).toMatchObject({ status: 'error' });
	});
	it('saves the tags the songbook has and says which it left out', async () => {
		const events = await run(anna, { mode: 'text', text: '# Pieseň s tagmi\nInterpret: Kapucíni & Stanley\nAutor: Michal Hirko\nTagy: Radostná, alternative christian\nC\nla la' }, quiet);
		const id = events.find((e) => e.status === 'saved')!.id;
		expect(query('SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE song_id = ?', id)).toEqual([{ name: 'radostná' }]);
		expect(events).toContainEqual({ status: 'info', label: 'Pieseň s tagmi: tagy, ktoré Partsheet nemá, vynechané: alternative christian' });
		// "Interpret:" is who sings it, "Autor:" who wrote it, and stays in the song
		expect(rows().at(-1)).toMatchObject({ artist: 'Kapucíni & Stanley', content: expect.stringContaining('Autor: Michal Hirko') });
	});
	it('gives chords to a song the songbook has without them, and leaves one with chords alone', async () => {
		const events = await run(anna, { mode: 'text', text: '# Bez akordov\nKapucíni\nTagy: radostná\nC         G\nPrvý riadok\nAm        F\nDruhý riadok\n---\n# Ty si môj Pán\nGodzone\nD\nTy si môj Pán' }, quiet);
		expect(events).toContainEqual({ status: 'updated', id: 2, title: 'Bez akordov' });
		expect(events).toContainEqual({ status: 'duplicate', id: 1, title: 'Ty si môj Pán' });
		expect(query('SELECT content, needs_review, public FROM songs WHERE id = 2')).toEqual([{ content: 'C         G\nPrvý riadok\nAm        F\nDruhý riadok', needs_review: 1, public: 1 }]);
		expect(query('SELECT tag_id FROM song_tags WHERE song_id = 2 ORDER BY tag_id')).toEqual([{ tag_id: 1 }, { tag_id: 2 }]);
		expect(query("SELECT content FROM songs WHERE id = 1")).toEqual([{ content: 'G\nla' }]);
	});
	it('lets only the owner or an admin give chords to a song', async () => {
		const d = new DatabaseSync(file);
		d.exec("UPDATE songs SET content = 'Prvý riadok' WHERE id = 2");
		d.close();
		const events = await run(boris, { mode: 'text', text: '# Bez akordov\nKapucíni\nC\nPrvý riadok' }, quiet);
		expect(events).toContainEqual({ status: 'duplicate', id: 2, title: 'Bez akordov' });
		expect(query('SELECT content FROM songs WHERE id = 2')).toEqual([{ content: 'Prvý riadok' }]);
	});
	it('keeps notes only when every bar fits the meter', async () => {
		const good = 'X:1\nM:4/4\nL:1/8\nK:G\nD2 | G2 A2 B2 c2 | d8 |]';
		const bad = 'X:1\nM:4/4\nL:1/8\nK:G\nG2 A2 B2 | c2 d2 e2 f2 g2 | d8';
		const events = await run(anna, { mode: 'text', text: `# S notami\nAnna\nC\nla la\n\n${good}\n---\n# Zlé noty\nAnna\nG\nlu lu\n\n${bad}` }, quiet);
		const [ok, wrong] = events.filter((e) => e.status === 'saved').map((e) => e.id);
		expect(notes()[ok!]).toMatchObject({ abc: good + '\n', by: 'Anna', source: 'Z importu' });
		expect(notes()[wrong!]).toBeUndefined();
		expect(events).toContainEqual({ status: 'info', label: '(2/2) Zlé noty: noty neuložené, nesedia takty: takt 2 má 5/4 namiesto 4/4' });
		// the ABC is not left in the song's text
		expect(query('SELECT content FROM songs WHERE id = ?', ok!)).toEqual([{ content: 'C\nla la' }]);
	});
	it('reads a text file in the old Windows encoding', async () => {
		const bytes = new Uint8Array([...new TextEncoder().encode('# '), 0x9a, 0x74, 0x76, 0x72, 0x74, 0x6f, 0x6b, 10, 0x43, 10, 0x9e, 0x69, 0x76, 0x6f, 0x74]); // # štvrtok / C / život
		const events = await run(anna, { mode: 'file', file: new File([bytes], 'piesen.txt') }, { private: false, youtube: false });
		expect(events).toContainEqual(expect.objectContaining({ status: 'saved', title: 'štvrtok' }));
	});
	it('keeps different songs with the same or numbered title separate, and saves categories like Ľudovky', async () => {
		const text = [
			'# František\nInterpret: Kapucíni & Stanley\nAutor: Milan Majda\nDm F G\nFrantišek do boja šiel, cestou Kráľa uvidel\nčlovek múdry stál',
			'# František\nInterpret: Kapucíni & Stanley\nAutor: Jakub Patay\nD C D C\nZaprášenou planinou kráča človek sám\ns roztrhanou kapucňou',
			'# Rock and roll\nInterpret: Kapucíni & Stanley\nG C D G\nMal by si byť veľmi dobrý vravievala moja mať',
			'# Rock and roll 2\nInterpret: Kapucíni & Stanley\nG C7 D G\nBiely čierny žltý sivý alebo aj červený',
			'# A ja taká dzivočka\nKategória: Ľudovky\nC G C\nA ja taká dzivočka cingi lingi bom'
		].join('\n---\n');
		const events = await run(anna, { mode: 'text', text }, quiet);
		const saved = events.filter((e) => e.status === 'saved');
		expect(saved.map((e) => e.title)).toEqual(['František', 'František', 'Rock and roll', 'Rock and roll 2', 'A ja taká dzivočka']);
		const folk = saved.at(-1)!;
		expect(query('SELECT c.name FROM songs s JOIN categories c ON c.id = s.category_id WHERE s.id = ?', folk.id)).toEqual([{ name: 'Ľudovky' }]);
	});
	it('keeps an existing song as primary and attaches a book source when the same song comes from another artist', async () => {
		const d = new DatabaseSync(file);
		d.exec(`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
			(50, 'Verný Boh', 'Heartbeat', 1, 2, 1, 0, '2026-11-01', '2026-11-01',
			 'G        D\nTy si verný Boh aj keď sa zdá že spíš\nEm       C\nTvoja láska nikdy nekončí môj Kráľ',
			 'Ty si verný Boh aj keď sa zdá že spíš\nTvoja láska nikdy nekončí môj Kráľ', 50);`);
		d.close();
		const text = '# Verný Boh\nInterpret: Jana Zubajová\nZdroj: Godzone spevník (Chvály), s. 65\nCapo 2\n\nA        E\nTy si verný Boh aj keď sa zdá že spíš\nF#m      D\nTvoja láska nikdy nekončí môj Kráľ';
		const events = await run(anna, { mode: 'text', text }, quiet);
		expect(events).toContainEqual({ status: 'source', id: 50, title: 'Verný Boh', source: 'Godzone spevník (Chvály), s. 65' });
		// Karchi's edited version stays untouched
		expect(query('SELECT artist, content FROM songs WHERE id = 50')).toEqual([
			{ artist: 'Heartbeat', content: 'G        D\nTy si verný Boh aj keď sa zdá že spíš\nEm       C\nTvoja láska nikdy nekončí môj Kráľ' }
		]);
		const srcs = JSON.parse(fs.readFileSync(path.join(dir, 'song-sources.json'), 'utf8'));
		expect(srcs['50']).toMatchObject([{ source: 'Godzone spevník (Chvály), s. 65', artist: 'Jana Zubajová', capo: 2, content: expect.stringContaining('A        E') }]);
	});

	it('matches an existing song even when stored lyrics contain zero-width joiners', async () => {
		const d = new DatabaseSync(file);
		d.prepare(`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics)
			VALUES (637, 'Ješua', 'John Wilds', 1, 2, 1, 0, '2026-01-01', '2026-01-01', ?, ?)`).run(
			'Am          F\nMôj milo\u200dvaný najkrajší z tisícov\nC          G\nJešua a a a a',
			'Môj milo\u200dvaný najkrajší z tisícov\nJešua a a a a'
		);
		d.close();
		const evs = await run(anna, {
			mode: 'text',
			text: '# Ješua\nInterpret: Bdúr\nZdroj: Godzone spevník (Chvály), s. 26\n\nF          G\nMôj milovaný najkrajší z tisícov\nAm         Em\nJešua a a a a'
		}, quiet);
		expect(evs).toContainEqual({ status: 'source', id: 637, title: 'Ješua', source: 'Godzone spevník (Chvály), s. 26' });
		expect(query("SELECT id FROM songs WHERE title = 'Ješua'")).toEqual([{ id: 637 }]);
		const srcs = JSON.parse(fs.readFileSync(path.join(dir, 'song-sources.json'), 'utf8'));
		expect(srcs['637']).toMatchObject([{ source: 'Godzone spevník (Chvály), s. 26', artist: 'Bdúr' }]);
	});
});
