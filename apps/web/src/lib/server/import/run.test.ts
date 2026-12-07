// A text import end to end on a database with the real schema: songs land as drafts of whoever imported them,
// a song already in the songbook is not saved twice, a broken input says why.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-import-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '');
	INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
		(1, 'Ty si môj Pán', 'Godzone', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'la', 'la', 0);`);
db.close();
process.env.PARTSHEET_DB = file;
const { runImport } = await import('./run.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };
const run = async (...a: Parameters<typeof runImport>) => {
	const out = [];
	for await (const e of runImport(...a)) out.push(e);
	return out;
};
const rows = () => {
	const d = new DatabaseSync(file);
	try {
		return d.prepare('SELECT id, title, artist, owner_id, public, needs_review, capo, content FROM songs WHERE id > 1 ORDER BY id').all();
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
	it('reads a text file in the old Windows encoding', async () => {
		const bytes = new Uint8Array([...new TextEncoder().encode('# '), 0x9a, 0x74, 0x76, 0x72, 0x74, 0x6f, 0x6b, 10, 0x43, 10, 0x9e, 0x69, 0x76, 0x6f, 0x74]); // # štvrtok / C / život
		const events = await run(anna, { mode: 'file', file: new File([bytes], 'piesen.txt') }, { private: false, youtube: false });
		expect(events).toContainEqual(expect.objectContaining({ status: 'saved', title: 'štvrtok' }));
	});
});
