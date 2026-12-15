// The check queue on a database with the real schema: only songs tagged „overiť s nahrávkou“ or „na kontrolu“ with a video, only the
// user's own (all for an admin), in title order; the next song is the one after, or the first when it was the last.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-kontrola-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
const song = (id: number, title: string, owner: number, youtube: string | null, pub = 0) =>
	`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, lyrics, views)
	 VALUES (${id}, '${title}', 'Miro Jaroš', 1, ${owner}, ${pub}, 1, ${youtube ? `'${youtube}'` : 'NULL'}, '', '', 'la', 'la', 0);`;
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'karel', 'Karel', '', ''), (3, 'anna', 'Anna', '', '');
	INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou'), (2, 'detská');
	${song(10, 'Tráva', 2, 'https://www.youtube.com/watch?v=aaaaaaaaaaa')}
	${song(11, 'Afrika', 2, 'https://youtu.be/bbbbbbbbbbb')}
	${song(12, 'Hora', 2, null)}
	${song(13, 'Bez teba', 3, 'https://youtu.be/ccccccccccc')}
	${song(14, 'Čierny dážď', 2, 'https://youtu.be/ddddddddddd')}
	${song(15, 'Dobrá novina', 2, 'https://youtu.be/eeeeeeeeeee', 1)}
	${song(16, 'Ej, slama', 2, null, 1)}
	INSERT INTO song_tags (song_id, tag_id) VALUES (10, 1), (11, 1), (12, 1), (13, 1), (14, 2);`);
db.close();
process.env.PARTSHEET_DB = file;
const { queue, nextAfter, videoId, waiting, checked } = await import('./kontrola.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const karel = { id: 2, username: 'karel', name: 'Karel', admin: false };
const admin = { id: 9, username: 'admin', name: 'Admin', admin: true };

describe('the check queue', () => {
	it('has the tagged songs and the songs na kontrolu with a video that the user may edit, by title', () => {
		expect(queue(karel)).toEqual([11, 15, 10]);
		expect(queue(admin)).toEqual([11, 13, 15, 10]);
	});
	it('a public song not finished yet waits, a private one does not; Overené finishes it', () => {
		expect(waiting({ tags: [], public: true, needsReview: true })).toBe(true);
		expect(waiting({ tags: [], public: false, needsReview: true })).toBe(false);
		const edit = { title: 'x', artist: null, content: 'la', needsReview: true, public: true, difficulty: null, instruments: [], tags: ['overiť s nahrávkou', 'vianočná'], youtube: null, nsfw: false, capo: 0 };
		expect(checked(edit)).toMatchObject({ needsReview: false, public: true, tags: ['vianočná'] });
	});
	it('goes on to the next song, then back to the first; none when it was the only one', () => {
		expect(nextAfter(karel, 11)).toBe(15);
		expect(nextAfter(karel, 10)).toBe(11);
		expect(nextAfter(karel, 14)).toBe(11);
		expect(nextAfter({ ...karel, id: 3 }, 13)).toBeNull();
	});
	it('reads the video id from each kind of link', () => {
		expect(videoId('https://www.youtube.com/watch?v=jqXM6yYy2T0&t=3')).toBe('jqXM6yYy2T0');
		expect(videoId('https://youtu.be/jqXM6yYy2T0')).toBe('jqXM6yYy2T0');
		expect(videoId('https://www.youtube-nocookie.com/embed/jqXM6yYy2T0')).toBe('jqXM6yYy2T0');
		expect(videoId('https://www.deezer.com/track/1')).toBeNull();
		expect(videoId(null)).toBeNull();
	});
});
