import { describe, expect, it } from 'vitest';
import { akcia, klucInterpretov, klucNazvu, levelZ, spotifyId, xpLevelu, ytId } from './zoznam.ts';

describe('links', () => {
	it('reads the video from any link to it', () => {
		for (const l of ['https://www.youtube.com/watch?v=jqXM6yYy2T0', 'https://youtu.be/jqXM6yYy2T0?si=x', 'music.youtube.com/watch?list=a&v=jqXM6yYy2T0', 'https://www.youtube.com/shorts/jqXM6yYy2T0', 'https://www.youtube-nocookie.com/embed/jqXM6yYy2T0']) expect(ytId(l)).toBe('jqXM6yYy2T0');
		for (const l of ['https://evil.sk/watch?v=jqXM6yYy2T0', 'https://www.youtube.com/watch?v=short', 'javascript:alert(1)', '', null]) expect(ytId(l)).toBeNull();
	});
	it('reads the track from a Spotify link', () => {
		for (const l of ['https://open.spotify.com/track/446T5kOwio9tfwEKKrA6AX?si=1', 'https://open.spotify.com/intl-sk/track/446T5kOwio9tfwEKKrA6AX', 'spotify:track:446T5kOwio9tfwEKKrA6AX']) expect(spotifyId(l)).toBe('446T5kOwio9tfwEKKrA6AX');
		expect(spotifyId('https://open.spotify.com/album/446T5kOwio9tfwEKKrA6AX')).toBeNull();
	});
});

describe('names as they are compared', () => {
	it('leaves out what only says how it was recorded', () => {
		for (const t of ['Môj Duch jasá - Live', 'Môj duch jasá [Live]', 'Môj duch jasá (feat. ESPE)', 'Môj Duch jasá - Live Recording']) expect(klucNazvu(t)).toBe('mojduchjasa');
		expect(klucNazvu('Môj Duch jasá (O Kristus) [Live]')).toBe('mojduchjasaokristus');
		expect(klucNazvu('Ži')).toBe('zi');
	});
	it('takes every artist by itself', () => expect(klucInterpretov('Piar Music, ESPE & Ján')).toEqual(['piarmusic', 'espe', 'jan']));
});

it('level n needs 25 × n² XP', () => {
	expect([0, 24, 25, 99, 100, 10_000].map(levelZ)).toEqual([0, 0, 1, 1, 2, 20]);
	expect(xpLevelu(20)).toBe(10_000);
});

describe('the step a row offers', () => {
	const web = { import: true, modNavstevnika: 'lyrics' };
	const r = { key: 'sp:a:1', stav: 'none' as const, yt: 'jqXM6yYy2T0', piesen: null };
	it('adds a missing song with its recording filled in, a visitor signs in first', () => {
		expect(akcia(r, true, web)?.href).toBe('/chords/import?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DjqXM6yYy2T0&zoznam=sp%3Aa%3A1');
		expect(akcia(r, false, web)?.href).toMatch(/^\/prihlasenie\?spat=%2Fchords%2Fimport/);
		expect(akcia({ ...r, yt: null }, true, web)).toMatchObject({ href: '/chords/import?zoznam=sp%3Aa%3A1', text: 'Pridať ručne' });
		expect(akcia(r, true, { ...web, import: false })?.href).toBe('/chords/nova?zoznam=sp%3Aa%3A1');
	});
	it('plays a finished one, checks one that waits only for who may finish it', () => {
		const p = { id: 7, upravi: false, video: true };
		expect(akcia({ ...r, stav: 'done', piesen: p }, false, web)).toMatchObject({ href: '/lyrics/song/7', text: 'Zahrať' });
		expect(akcia({ ...r, stav: 'review', piesen: p }, true, web)).toMatchObject({ href: '/chords/song/7', text: 'Otvoriť' });
		expect(akcia({ ...r, stav: 'review', piesen: { ...p, upravi: true } }, true, web)).toMatchObject({ href: '/chords/song/7/kontrola', text: 'Overiť' });
		expect(akcia({ ...r, stav: 'review', piesen: { ...p, upravi: true, video: false } }, true, web)).toMatchObject({ href: '/chords/song/7', text: 'Overiť' });
		expect(akcia({ ...r, stav: 'edge' }, true, web)).toBeNull();
	});
});
