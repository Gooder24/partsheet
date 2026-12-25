import { describe, expect, it, vi } from 'vitest';
import { skusobnaDb } from './skusobna.ts';

// parodie.dvoriste.xyz: a visitor reads the words alone and no Dark song; chords, notes and songbooks are for someone signed in
vi.stubEnv('VITE_WEB', 'parodie');
skusobnaDb(`INSERT INTO categories (id, name) VALUES (1, 'Paródie');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (3, 'boris', 'Boris', '', '');
	INSERT INTO songs (id, title, category_id, owner_id, public, dark, original_title, chord_checks, created, modified, content, views) VALUES
		(1, 'Svetlá', 1, NULL, 1, 0, 'Pôvodná', '["Am: riadok 1"]', '', '', 'Am7   G\nLaslo spieva', 30), (2, 'Tmavá', 1, NULL, 1, 1, NULL, NULL, '', '', 'Em\nlen pre nás', 20);
	INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics_of(content) FROM songs;`);
const { library, song, anyPrivate, seesPrivate } = await import('./songs.ts');
const { state, wholeSongs } = await import('./spevnik.ts');
const { pageOf, songbookOf } = await import('#lib/spevnik.ts');
const { modesFor, FIRST } = await import('#lib/modes.ts');
const { handle } = await import('../../hooks.server.ts');
const boris = { id: 3, username: 'boris', name: 'Boris', admin: false };

describe('Dvorište', () => {
	it('gives a visitor the words of the songs that are not Dark, and everything to someone signed in', () => {
		expect(library(null, '').songs.map((s) => s.id)).toEqual([1]);
		expect(library(null, 'len').total).toBe(0);
		expect(JSON.stringify(song(1, null))).not.toMatch(/Am/);
		expect(song(1, null)).toMatchObject({ content: 'Laslo spieva', originalTitle: 'Pôvodná' });
		expect(song(2, null)).toBeNull();
		expect(song(1, boris)).toMatchObject({ content: 'Am7   G\nLaslo spieva', chordChecks: ['Am: riadok 1'] });
		expect(song(2, boris)).toMatchObject({ dark: true });
		expect([seesPrivate(null), seesPrivate(boris), anyPrivate([1]), anyPrivate([2])]).toEqual([false, true, false, true]);
	});
	it('gives their phones the same', () => {
		const [host, clen] = [state(null, null), state(boris, null)];
		expect(host.v).not.toBe(clen.v);
		expect([host, clen].map((s) => s.songs!.map(([id]) => id))).toEqual([[1], [1]]);
		expect(JSON.stringify(wholeSongs())).not.toMatch(/Am/);
		expect(wholeSongs(undefined, true)[0]!.content).toContain('Am7');
		const kniha = songbookOf(wholeSongs(), host.frame!);
		expect(pageOf(kniha, null, new URL('https://x/chords/song/1'))).toBeNull();
		expect(pageOf(kniha, null, new URL('https://x/lyrics/song/1'))).not.toBeNull();
	});
	it('sends a visitor to the words', async () => {
		expect([FIRST, ...modesFor(false).map((m) => m.id)]).toEqual(['lyrics', 'lyrics', 'zoznam']);
		const kam = async (address: string) => {
			const res = await handle({ event: { url: new URL(address, 'https://x'), request: new Request(new URL(address, 'https://x')), cookies: { get: () => undefined, set: () => {} }, locals: {} }, resolve: () => new Response('ok') } as never);
			return res.headers.get('location');
		};
		expect(await Promise.all(['/chords/song/1?q=a', '/notes', '/manager/5', '/lyrics', '/zoznam'].map(kam))).toEqual(['/lyrics/song/1?q=a', '/lyrics', '/lyrics', null, null]);
	});
});
