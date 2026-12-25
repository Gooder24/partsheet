// The check queues on a database with the real schema: first the songs whose words the import was not sure of (tagged, or
// with a [word?] left in them), then the others „bez kontroly“; only with a video, only the user's own (all for an
// admin), in title order. The next song is the one after in the same queue, or the first when it was the last.
import { describe, expect, it } from 'vitest';
import { skusobnaDb } from './skusobna.ts';

const song = (id: number, title: string, owner: number, youtube: string | null, pub = 0, content = 'la') =>
	`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, views)
	 VALUES (${id}, '${title}', 'Miro Jaroš', 1, ${owner}, ${pub}, 1, ${youtube ? `'${youtube}'` : 'NULL'}, '', '', '${content}', 0);`;
skusobnaDb(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'karel', 'Karel', '', ''), (3, 'anna', 'Anna', '', '');
	INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou'), (2, 'detská'), (3, 'Veľa neistých slov');
	${song(10, 'Tráva', 2, 'https://www.youtube.com/watch?v=aaaaaaaaaaa')}
	${song(11, 'Afrika', 2, 'https://youtu.be/bbbbbbbbbbb')}
	${song(12, 'Hora', 2, null)}
	${song(13, 'Bez teba', 3, 'https://youtu.be/ccccccccccc')}
	${song(14, 'Čierny dážď', 2, 'https://youtu.be/ddddddddddd')}
	${song(15, 'Dobrá novina', 2, 'https://youtu.be/eeeeeeeeeee', 1)}
	${song(16, 'Ej, slama', 2, null, 1)}
	${song(17, 'Fujara', 2, 'https://youtu.be/fffffffffff', 1, 'spieva [fujera?] v noci')}
	${song(18, 'Gazda', 2, 'https://youtu.be/ggggggggggg', 1)}
	${song(19, 'Chata', 2, 'https://youtu.be/hhhhhhhhhhh', 1)}
	INSERT INTO song_tags (song_id, tag_id) VALUES (10, 1), (11, 1), (12, 1), (13, 1), (14, 2), (18, 3);`);
const { queue, others, queueOf, nextAfter, checked } = await import('./kontrola.ts');
const { waiting, unchecked } = await import('#lib/kontrola.ts');

const karel = { id: 2, username: 'karel', name: 'Karel', admin: false };
const admin = { id: 9, username: 'admin', name: 'Admin', admin: true };

describe('the check queue', () => {
	it('has the songs with unsure words and a video that the user may edit, by title; the sure ones wait in the other', () => {
		expect(queue(karel)).toEqual([11, 17, 18, 10]);
		expect(queue(admin)).toEqual([11, 13, 17, 18, 10]);
		expect(others(karel)).toEqual([15, 19]);
		expect([17, 15, 16].map((id) => queueOf(karel, id).length)).toEqual([4, 2, 4]);
	});
	it('knows a song it should open by itself from one that only nobody has checked', () => {
		const s = { tags: [], public: true, needsReview: true, content: 'la' };
		expect([waiting(s), unchecked(s)]).toEqual([false, true]);
		expect([{ content: 'la [lo?]' }, { tags: [{ name: 'Neopravené modelom' }] }, { tags: [{ name: 'overiť s nahrávkou' }], needsReview: false }].map((x) => waiting({ ...s, ...x }))).toEqual([true, true, true]);
		// a private song is nobody's to check, a finished one is done
		expect([{ public: false }, { needsReview: false }].map((x) => unchecked({ ...s, content: 'la [lo?]', ...x }))).toEqual([false, false]);
	});
	it('Overené finishes a song: not „bez kontroly“, no unsure tag', () => {
		const edit = { title: 'x', artist: null, content: 'la', needsReview: true, public: true, difficulty: null, instruments: [], tags: ['overiť s nahrávkou', 'Veľa neistých slov', 'vianočná'], youtube: null, nsfw: false, capo: 0 };
		expect(checked(edit)).toMatchObject({ needsReview: false, public: true, tags: ['vianočná'] });
	});
	it('goes on to the next song of the same queue, then back to its first; none when it was the only one', () => {
		expect(nextAfter(karel, 11)).toBe(17);
		expect(nextAfter(karel, 10)).toBe(11);
		expect(nextAfter(karel, 15)).toBe(19);
		expect(nextAfter(karel, 19)).toBe(15);
		expect(nextAfter(karel, 14)).toBe(11);
		expect(nextAfter({ ...karel, id: 3 }, 13)).toBeNull();
	});
});
