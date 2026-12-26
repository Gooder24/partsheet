import { describe, expect, it } from 'vitest';
import { searchOffline, type Searched } from './search.ts';

const song = (id: number, title: string, content: string, more: Partial<Searched> = {}) => ({
	id, title, artist: null, category: null, public: true, nsfw: false, needsReview: false, difficulty: null, views: 0,
	tags: [], instruments: [], tempo: null, line: null, content, ...more
});
// most opened first, as the server sends it
const index = {
	songs: [
		song(7, 'Svätý', 'Svätý, svätý, svätý Pán\nNebo i zem sú plné tvojej slávy', { views: 90, category: 'Duchovné', tags: [{ name: 'omša', color: null }], difficulty: 'easy' }),
		song(3, 'Vietor', 'Duch Svätý ako vietor\nveje kam chce', { views: 40, category: 'Duchovné', artist: 'Lámači', instruments: ['guitar'] }),
		song(5, 'Ticho', 'Tichá noc, svätá noc', { views: 10, category: 'Ľudovky', tempo: 66 })
	],
	categories: [],
	facets: { tags: [], difficulties: [], instruments: [], tempos: [] }
};
const find = (search: string) => searchOffline(index, new URL(`https://x/chords${search}`));

describe('searchOffline', () => {
	it('ignores case and diacritics and matches the start of words, most opened first', () => {
		expect(find('?q=svaty').songs.map((s) => s.id)).toEqual([7, 3]);
		expect(find('?q=SVAT').songs.map((s) => s.id)).toEqual([7, 3, 5]);
		expect(find('?q=atý').total).toBe(0);
	});

	it('needs every word, from the title, artist or lyrics', () => {
		expect(find('?q=duch+vietor').songs.map((s) => s.id)).toEqual([3]);
		expect(find('?q=lamaci').songs.map((s) => s.id)).toEqual([3]);
		expect(find('?q=duch+noc').total).toBe(0);
	});

	it('shows the matched lyrics line', () => {
		const [hit] = find('?q=veje').songs;
		expect(hit.line?.filter((s) => s.hit).map((s) => s.t)).toEqual(['veje']);
		expect(hit).not.toHaveProperty('content');
	});

	it('narrows by tag, difficulty and instrument, alone and with words', () => {
		expect(find('?tag=omša').songs.map((s) => s.id)).toEqual([7]);
		expect(find('?obtiaznost=easy&q=svat').songs.map((s) => s.id)).toEqual([7]);
		expect(find('?nastroj=guitar').songs.map((s) => s.id)).toEqual([3]);
		expect(find('').total).toBe(3);
		expect(find('?q=noc&tag=omša').total).toBe(0);
	});

	it('narrows by the tempo band of the notes', () => {
		expect(find('?tempo=pomale').songs.map((s) => s.id)).toEqual([5]);
		expect(find('?tempo=rychle').total).toBe(0);
	});

	it('narrows by category', () => {
		expect(find('?kategoria=%C4%BDudovky').songs.map((s) => s.id)).toEqual([5]);
		expect(find('?kategoria=Duchovn%C3%A9').songs.map((s) => s.id)).toEqual([7, 3]);
	});

	it('keeps the liturgical songs in a list of their own, in the order of the Mass', () => {
		const songs = [song(1, 'Baránok', 'Baránok Boží', { ord: 'baranok' }), song(2, 'Pieseň o baránkovi', 'Baránok náš'), song(3, 'Kyrie', 'Pane, zmiluj sa', { ord: 'kyrie' })];
		const go = (search: string) => { const p = searchOffline({ ...index, songs }, new URL(`https://x/chords${search}`)); return [p.druh, p.songs.map((s) => s.id), p.pocty]; };
		expect(go('')).toEqual(['piesne', [2], { piesne: 1, liturgicke: 2 }]);
		expect(go('?druh=liturgicke')).toEqual(['liturgicke', [3, 1], { piesne: 1, liturgicke: 2 }]);
		// what is only among the liturgical is not hidden behind an empty list
		expect(go('?q=zmiluj')).toEqual(['liturgicke', [3], { piesne: 0, liturgicke: 1 }]);
		expect(go('?q=zmiluj&druh=piesne')).toEqual(['piesne', [], { piesne: 0, liturgicke: 1 }]);
	});

	it('keeps the query for Späť and the filter chips', () => {
		const page = find('?q=noc&tag=om%C5%A1a');
		expect(page.q).toBe('noc');
		expect(page.filter.tag).toBe('omša');
		expect(page.search).toBe('?q=noc&tag=om%C5%A1a');
	});
});
