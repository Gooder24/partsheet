// The check queue on a database with the real schema: only public songs „bez kontroly“ tagged unsure with a video, only the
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
const song = (id: number, title: string, owner: number, youtube: string | null, review = 1) =>
	`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, lyrics, views)
	 VALUES (${id}, '${title}', 'Miro Jaroš', 1, ${owner}, 1, ${review}, ${youtube ? `'${youtube}'` : 'NULL'}, '', '', 'la', 'la', 0);`;
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'karel', 'Karel', '', ''), (3, 'anna', 'Anna', '', '');
	INSERT INTO tags (id, name) VALUES (1, 'Veľa neistých slov'), (2, 'detská'), (3, 'Neopravené modelom');
	${song(10, 'Tráva', 2, 'https://www.youtube.com/watch?v=aaaaaaaaaaa')}
	${song(11, 'Afrika', 2, 'https://youtu.be/bbbbbbbbbbb')}
	${song(12, 'Hora', 2, null)}
	${song(13, 'Bez teba', 3, 'https://youtu.be/ccccccccccc')}
	${song(14, 'Čierny dážď', 2, 'https://youtu.be/ddddddddddd', 0)}
	${song(15, 'Biela zástava', 2, 'https://youtu.be/eeeeeeeeeee')}
	${song(16, 'Aquas', 2, 'https://youtu.be/fffffffffff')}
	INSERT INTO song_tags (song_id, tag_id) VALUES (10, 1), (11, 1), (12, 1), (13, 1), (14, 1), (15, 2), (16, 3);`);
db.close();
process.env.PARTSHEET_DB = file;
const { queue, nextAfter, videoId, waiting, checked } = await import('./kontrola.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const karel = { id: 2, username: 'karel', name: 'Karel', admin: false };
const admin = { id: 9, username: 'admin', name: 'Admin', admin: true };

describe('the check queue', () => {
	it('has the tagged songs with a video that the user may edit, by title', () => {
		// 15 is „bez kontroly“ with a video, but its words were sure: it is not checked against the video
		expect(queue(karel)).toEqual([11, 16, 10]);
		expect(queue(admin)).toEqual([11, 16, 13, 10]);
	});
	it('waits only for an unsure song, and the check drops what made it unsure', () => {
		const s = (tags: string[], needsReview = true) => ({ public: true, needsReview, tags: tags.map((name) => ({ name })) });
		expect(waiting(s(['Veľa neistých slov']))).toBe(true);
		expect(waiting(s(['Neopravené modelom', 'detská']))).toBe(true);
		expect(waiting(s(['detská']))).toBe(false);
		expect(waiting(s(['Veľa neistých slov'], false))).toBe(false);
		const edit = { tags: ['Veľa neistých slov', 'detská'], needsReview: true } as Parameters<typeof checked>[0];
		expect(checked(edit)).toMatchObject({ tags: ['detská'], needsReview: false });
	});
	it('goes on to the next song, then back to the first; none when it was the only one', () => {
		expect(nextAfter(karel, 11)).toBe(16);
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
