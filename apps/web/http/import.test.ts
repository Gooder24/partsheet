// Was lib/server/import/run.test.ts and photo.test.ts: an import end to end over POST /chords/import/beh (the answer is a
// stream of events). The sites it reads are a stand-in (PARTSHEET_SIET), the photo reader is a stand-in (PARTSHEET_AUDIO_URL).
// The pure parts (chords, text, formats, the sites' readers) stay unit tests: lib/server/import/*.test.ts.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, type Got, send, startApp, stub } from './harness.ts';

type Ev = { status: string; [k: string]: unknown };
const TEXT = '# Prvá pieseň\nAutor A\nCapo 2\nC        G\nPrvý riadok textu\n---\n# Ty si môj Pán\nGodzone\nG D\nTy si môj Pán\n---\n# Druhá\nAutor B\n[Am]Druhý [F]riadok';

let app: App;
let siet: Awaited<ReturnType<typeof stub>>;
let audio: Awaited<ReturnType<typeof stub>>;
before(async () => {
	// the import's sites: every page goes through this stand-in, which answers with a page that holds no song
	siet = await stub((g, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<html><body><p>nič</p></body></html>'); });
	// the photo reader: every photo is the same songbook page
	audio = await stub((g, res) => {
		const photo = g.method === 'POST' && g.url.startsWith('/fotka') && g.headers['content-type'] !== 'application/pdf';
		res.writeHead(photo ? 200 : 503, { 'content-type': 'application/json' });
		res.end(JSON.stringify(photo ? { text: '# Ranná z fotky\nAutor: Ján Novák\nCapo 2\n\n[G]Ráno ťa chvá[C]lim,\nve[G]čer ti spievam.' } : { error: 'skúšobná služba nahrávky nečíta' }));
	});
	app = await startApp({
		env: { PARTSHEET_SIET: siet.base, PARTSHEET_AUDIO_URL: audio.base },
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné'), (9, 'Ľudovky');
		INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
		INSERT INTO tag_groups (id, slug, name, color, position) VALUES (1, 'nalada', 'Nálada', '#000', 1);
		INSERT INTO tags (id, name, group_id) VALUES (1, 'radostná', 1), (2, 'pokojná', 1);
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
			(1, 'Ty si môj Pán', 'Godzone', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'G\nla', 'la', 0),
			(2, 'Bez akordov', 'Kapucíni', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'Prvý riadok\nDruhý riadok', 'Prvý riadok Druhý riadok', 0);
		INSERT INTO song_tags (song_id, tag_id) VALUES (2, 2);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`
	});
});
after(async () => {
	await app.stop();
	await siet.close();
	await audio.close();
});

/** The events of one import: the answer is `data: {json}` lines, the last one is `complete`. */
async function run(fields: Record<string, string | Blob>, who: 'anna' | 'boris' | null = 'anna') {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.append(k, v);
	const res = await send(app, '/chords/import/beh', { method: 'POST', form: f, who: who ?? undefined });
	const text = await res.text();
	const events = text.split('\n\n').filter((c) => c.startsWith('data: ')).map((c) => JSON.parse(c.slice(6)) as Ev);
	return { res, events };
}
const rows = () => app.sql<{ title: string; artist: string; owner_id: number; public: number; needs_review: number; capo: number; content: string }>(
	'SELECT title, artist, owner_id, public, needs_review, capo, content FROM songs WHERE id > 900000 ORDER BY id');

describe('a text import', () => {
	it('saves each song of a paste as a draft of whoever imported it, and skips one the songbook has', async () => {
		const { events } = await run({ mode: 'text', text: TEXT });
		assert.deepEqual(events.filter((e) => e.status === 'saved').map((e) => e.title), ['Prvá pieseň', 'Druhá']);
		assert.deepEqual(events.find((e) => e.status === 'duplicate'), { status: 'duplicate', id: 1, title: 'Ty si môj Pán' });
		assert.deepEqual(events.at(-1), { status: 'complete', saved: 2 });
		assert.deepEqual(rows().map((r) => ({ ...r })), [
			{ title: 'Prvá pieseň', artist: 'Autor A', owner_id: 2, public: 1, needs_review: 1, capo: 2, content: 'C        G\nPrvý riadok textu' },
			{ title: 'Druhá', artist: 'Autor B', owner_id: 2, public: 1, needs_review: 1, capo: 0, content: 'Am    F\nDruhý riadok' }
		]);
	});
	it('a private import is private to its owner', async () => {
		await run({ mode: 'text', text: '# Súkromná\nAutor C\n[C]Tajný riadok\n[G]Druhý riadok', private: 'on' }, 'boris');
		assert.deepEqual(rows().filter((r) => r.title === 'Súkromná').map((r) => [r.owner_id, r.public]), [[3, 0]]);
	});
	it('says what is wrong instead of saving nothing quietly', async () => {
		const { events } = await run({ mode: 'text', text: '   ' });
		assert.deepEqual(events, [{ status: 'error', error: 'Vlož text piesní.' }, { status: 'complete', saved: 0 }]);
	});
	it('a signed-out visitor is refused before anything is read', async () => {
		const res = await send(app, '/chords/import/beh', { method: 'POST', form: { mode: 'text', text: TEXT } });
		assert.equal(res.status, 401);
		assert.equal((await res.json() as { message: string }).message, 'Najprv sa prihlás.');
	});
	it('a text file in the old Windows encoding is read', async () => {
		// "# Starý súbor" and a chord line with "Prvý riadok", as Windows-1250 bytes: the letters that are not ASCII
		const cp1250: Record<string, number> = { 'ý': 0xfd, 'ú': 0xfa };
		const bytes = Buffer.from('# Star' + '\u0001' + ' s\u0002bor\nC        G\nPrv\u0001 riadok\n', 'latin1');
		// the two non-ASCII letters go in as their Windows-1250 bytes
		for (let i = 0; i < bytes.length; i++) {
			if (bytes[i] === 1) bytes[i] = cp1250['ý'];
			if (bytes[i] === 2) bytes[i] = cp1250['ú'];
		}
		const file = new Blob([bytes], { type: 'text/plain' });
		const { events } = await run({ mode: 'file', file });
		assert.ok(events.some((e) => e.status === 'saved' && e.title === 'Starý súbor'), JSON.stringify(events));
	});
});

describe('a photo import', () => {
	it('reads each photo through the photo reader and saves the song it finds', async () => {
		const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
		const { events } = await run({ mode: 'photo', artist: '', photos: jpg });
		const saved = events.find((e) => e.status === 'saved');
		assert.equal(saved?.title, 'Ranná z fotky');
		assert.equal(events.at(-1)?.status, 'complete');
		assert.equal(audio.got.at(-1)?.method, 'POST');
	});
	it('says so when a photo is not a song', async () => {
		const { events } = await run({ mode: 'photo', artist: '', photos: new Blob([new Uint8Array([1])], { type: 'application/pdf' }) });
		assert.equal(events.at(-1)?.status, 'complete');
	});
});

describe('a link import goes to the sites through the stand-in', () => {
	it('sends each page of a link to the stand-in as ?url=, with the same method and headers', async () => {
		const before = siet.got.length;
		await run({ mode: 'link', urls: 'https://example.org/pieseň?id=5' }, 'anna');
		const got = siet.got.slice(before);
		assert.ok(got.length >= 1, 'the stand-in got a request');
		const g: Got = got[0];
		assert.equal(g.method, 'GET');
		assert.equal(new URL(g.url, 'http://stub').searchParams.get('url'), 'https://example.org/pieseň?id=5');
		assert.match(String(g.headers['user-agent']), /Mozilla\/5\.0/);
		assert.equal(g.headers['accept-language'], 'sk,cs;q=0.9,en;q=0.8');
	});
	it('a link with nothing in it says so', async () => {
		const { events } = await run({ mode: 'link', urls: '  ' });
		assert.deepEqual(events, [{ status: 'error', error: 'Vlož aspoň jeden odkaz.' }, { status: 'complete', saved: 0 }]);
	});
});
