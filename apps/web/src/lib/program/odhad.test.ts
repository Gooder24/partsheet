import { describe, expect, it } from 'vitest';
import { odhad, zhodaSMisalom } from './odhad.ts';

const piesen = (title: string, lyrics: string, tags: string[] = [], tempo: number | null = null) => odhad({ title, artist: null, lyrics, tags, tempo });

describe('a song nobody has sorted yet', () => {
	it('goes by what it sings about', () => {
		expect(piesen('Chlieb života', 'Ty si chlieb života, chlieb z neba.\nTvoj oltár je môj domov, tvoje telo a krv ma živia.')).toMatchObject({ ord: null, casti: expect.arrayContaining(['prijimanie']) });
		expect(piesen('Zdravas, Matka', 'Zdravas, Mária, Matka naša.\nPanna, oroduj za nás, Mária.')).toMatchObject({ temy: expect.arrayContaining(['maria']), casti: ['zaver'], chvaly: ['maria'] });
		expect(piesen('Príď, Duchu', 'Príď, Duchu Svätý, príď, Duchu.\nDuchu Svätý, naplň nás.')).toMatchObject({ chvaly: expect.arrayContaining(['duch']) });
	});
	it('goes by the tags people gave it', () => {
		expect(piesen('Tichá', 'Tam, kde hviezda svieti.', ['vianočná'])).toMatchObject({ obdobia: ['vianoce'] });
		expect(piesen('Medveď', 'Medveď tancuje, medveď sa raduje.', ['detská'])).toMatchObject({ casti: [], chvaly: [], adoracia: false, temy: expect.arrayContaining(['detska']) });
		expect(piesen('Úvodná', 'Spievame spolu.', ['záver']).casti[0]).toBe('zaver');
	});
	it('is a part of the Ordinary when it has the words of the missal', () => {
		const svaty = 'Svätý, svätý, svätý Pán Boh všetkých svetov. Plné sú nebesia i zem tvojej slávy. Hosana na výsostiach. Požehnaný, ktorý prichádza v mene Pánovom. Hosana na výsostiach.';
		expect(piesen('Sanctus zo skúšky', svaty)).toMatchObject({ ord: 'svaty', casti: [], chvaly: [], temy: [] });
		expect(zhodaSMisalom('svaty', svaty)).toBe(100);
		expect(zhodaSMisalom('svaty', 'Svätý je náš Pán, celá zem ho chváli')).toBeLessThan(60);
		expect(zhodaSMisalom(null, svaty)).toBeUndefined();
	});
	it('stays out of the Mass when nothing says what it is', () => {
		expect(piesen('Bez slov', 'La la la la')).toMatchObject({ casti: [], chvaly: [] });
	});
});
