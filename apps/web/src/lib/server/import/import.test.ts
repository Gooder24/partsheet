// The old site's own checks of its import (tests/import_smoke.php on songbook_import), each with the result the
// PHP gave, so the port writes a song as the old import did.
import { describe, expect, it } from 'vitest';
import { fromResult, isAudioUrl } from './audio.ts';
import { isChordLine as engineIsChordLine } from '@partsheet/engine';
import { detectLanguage, isChordLine, normalizeChord, renderIr } from './chords.ts';
import { formatFinal } from './format.ts';
import { readWorship, scrape4334, scrapeMladeznicky, videoFits, worshipId, youtubeResults } from './sources.ts';
import { cleanTitle, extractUploadMeta, plaintextToIr, splitSongs, stripSongMeta, takeFields, titleLooksTruncated } from './text.ts';

describe('titles and chords', () => {
	it('drops a note about the chords from a title, keeps a real subtitle', () => {
		expect(cleanTitle('Tri slová (NAOZAJ správne akordy)')).toBe('Tri slová');
		expect(cleanTitle('Nádherný (Ve Tvém srdci je soucit)')).toBe('Nádherný (Ve Tvém srdci je soucit)');
	});
	it('writes chords the Slovak way', () => {
		expect(normalizeChord('F#mi7')).toBe('F#m7');
		expect(normalizeChord('Bmi')).toBe('Hm');
		expect(normalizeChord('Bbm')).toBe('Bm');
	});
	it('reads B as H only from an English source', () => {
		expect(normalizeChord('B', true)).toBe('H');
		expect(normalizeChord('Bb', true)).toBe('B');
		expect(normalizeChord('A#m', true)).toBe('Bm');
		expect(normalizeChord('B/D#', true)).toBe('H/D#');
		expect(normalizeChord('B')).toBe('B');
		expect(normalizeChord('H')).toBe('H');
		expect(normalizeChord('A#')).toBe('B');
	});
	it('knows the rarer spellings the sites use, and the songbook knows them too', () => {
		expect(normalizeChord('A\\C#')).toBe('A/C#');
		expect(normalizeChord('(d')).toBe('(Dm');
		for (const c of ['A\\C#', 'G\\H', '(d', 'Es', 'As', 'D7/9', 'A7/4', 'Dm7/4', 'D5+', 'A4sus']) {
			expect([c, isChordLine(normalizeChord(c)), engineIsChordLine(normalizeChord(c))]).toEqual([c, true, true]);
		}
	});
	it('reads a pasted A\\C# bass, over the words and in brackets', () => {
		expect(renderIr(plaintextToIr('D     A\\C#\nJežiš môj Pán'))).toBe('D     A/C#\nJežiš môj Pán');
		expect(renderIr(plaintextToIr('[D]Ježiš [A\\C#]môj Pán'))).toBe('D     A/C#\nJežiš môj Pán');
	});
	it('rejects a title glued from chords', () => {
		expect(titleLooksTruncated('Tlieskanie + G e h A')).toBe(true);
	});
	it('collapses a chord grid', () => {
		expect(formatFinal('| C | C | G | Am |')).toBe('C  G  Am');
	});
});

describe('links', () => {
	it('mladeznickyspevnik.sk keeps the part of a chord in <sup>', () => {
		const chord = (root: string, sup: string) => `<strong><span>[</span>${root}<sup>${sup}</sup><span>]</span></strong>`;
		const html = `<h1 id="category">Dobrá novina</h1><div class="accord">${chord('D', '')}Dobrá ${chord('f', '#')}šťastná ${chord('a', '7')}ho${chord('C', 'dim')}dina</div>`;
		const lines = renderIr(scrapeMladeznicky(html).ir).split('\n');
		expect(lines[0]!.trim().split(/\s+/)).toEqual(['D', 'F#m', 'Am7', 'Cdim']);
	});
	it('mladeznickyspevnik.sk gives stanzas, without the original key, the numbers or a fingering', () => {
		const html = `<h1 id="category">Pieseň</h1><div class="accord">
<span>(orig in F)</span><br />
<span>1. <strong><span>[</span>D<sup></sup><span>]</span></strong>Prvá sloha prvý riadok</span><br />
<span>&nbsp;&nbsp;&nbsp;&nbsp;prvá sloha druhý riadok</span><br />
<span>2. Druhá sloha prvý riadok</span><br />
<span>&nbsp;&nbsp;&nbsp;&nbsp;druhá sloha druhý riadok</span><br />
<span>Cdim</span><br />
<span>&nbsp;&nbsp;&nbsp;= xx2323</span><br />
</div>`;
		expect(formatFinal(renderIr(scrapeMladeznicky(html).ir))).toBe(
			'D\nPrvá sloha prvý riadok\nprvá sloha druhý riadok\n\nDruhá sloha prvý riadok\ndruhá sloha druhý riadok'
		);
	});
});

describe('Worship Leader', () => {
	const song = (xml: string, more: object = {}) => readWorship({ title: 'Pieseň', lang: 'sk', songkey: 'D', songxml: xml, ...more });
	const text = (s: ReturnType<typeof readWorship>) => formatFinal(renderIr(s.ir));
	it('reads the song number from every address the app makes', () => {
		expect(worshipId('https://songs.worshipleaderapp.com/#songinfo?song_id=63339&set_id=')).toBe('63339');
		expect(worshipId('https://songs.worshipleaderapp.com/song.html?song_id=63339')).toBe('63339');
		expect(worshipId('https://songs.worshipleaderapp.com/gloria-i63339')).toBe('63339');
		expect(worshipId('https://songs.worshipleaderapp.com/#page-set-view?set_id=5')).toBe('');
	});
	it('puts chords over the syllables, marks the chorus and its repeats', () => {
		const s = song(' <chorus><chord>D</chord>Glór<chord>G</chord>ia, <chord>A</chord>glóri<chord>D</chord>a<br />\n</chorus> <verse><chord>Em</chord>my Ťa chválime,<br />\n<chord>A4</chord>sláva<br />\n</verse> <chorus> Glória, glória<br />\n</chorus> <verse>Ježiš, Spasiteľ náš<br />\nBaránok Boží</verse>');
		expect(text(s)).toBe('   D   G   A    D\n®: Glória, glória\n\nEm\nmy Ťa chválime,\nA4\nsláva\n®\n\nJežiš, Spasiteľ náš\nBaránok Boží');
	});
	it('writes B and H the Slovak way from any of the app\'s spellings', () => {
		const chords = (c: string[], more: object) => text(song(`<verse>${c.map((x) => `<chord>${x}</chord>la `).join('')}</verse>`, more)).split('\n')[0]!.trim().split(/\s+/);
		expect(chords(['F', 'B&amp;', 'Gm/B&amp;'], { songkey: 'F' })).toEqual(['F', 'B', 'Gm/B']);
		expect(chords(['F', 'C', 'B'], { songkey: 'F' })).toEqual(['F', 'C', 'B']);
		expect(chords(['D', 'Bm', 'A'], { songkey: 'D' })).toEqual(['D', 'Hm', 'A']);
		expect(chords(['G', 'G/B'], { songkey: 'G', lang: 'en' })).toEqual(['G', 'G/H']);
		expect(chords(['Hm', 'B'], { songkey: 'D' })).toEqual(['Hm', 'B']);
		expect(chords(['DmG', '(A)', 'D Em C'], { songkey: 'C' })).toEqual(['Dm', 'G', 'A', 'D', 'Em', 'C']);
	});
	it('takes the authors, the capo and the song\'s own video', () => {
		const info = [{ type: 'wordsandmusic', value: 'BCC Worship' }, { type: 'wordsandmusic', value: 'Janka Šinková' }, { type: 'wordsandmusic', value: 'Wade, John Francis (circa 1710-1786)', virtual: 1 }];
		const files = [{ type: 'video', virtual: 1, video_details: { type: 'youtube', id: 'aaaaaaaaaaa' } }, { type: 'video', video_details: { type: 'youtube', id: 'in0SMYdZXs0' } }];
		expect(song('<verse>la</verse>', { info, files, capo: 3 })).toMatchObject({ artist: 'BCC Worship, Janka Šinková', capo: 3, youtube: 'https://www.youtube.com/watch?v=in0SMYdZXs0' });
		expect(song('<verse>la</verse>', { info: info.slice(2), capo: 18 })).toMatchObject({ artist: 'John Francis Wade', capo: 6, youtube: '' });
	});
});

describe('4334.sk', () => {
	const chord = (c: string, words: string) => `<span class="chwp-chord-lyrics-wrapper"><span class="chwp-chord-wrapper"><span class="chwp-chord${c ? '' : ' chwp-empty-chord'}">${c || '&nbsp;'}&nbsp;</span></span><span class="chwp-lyrics">${words && `<span class="chwp-words">${words}</span>`}</span></span>`;
	const row = (inner: string, left = '') => `<div class="chwp-lyrics-row-wrapper "><div class="chwp-lyrics-row-side chwp-side-left">${left}</div><div class="chwp-lyrics-row">${inner}</div></div>`;
	const note = (t: string) => `<span class="chwp-comment"> ${t}<br></span>`;
	it('keeps the chord before the first word, the artist and what is sung twice', () => {
		const s = scrape4334(`<h1>Dávam všetko</h1><div class="entry-meta"><a href="https://4334.sk/umelci/rieka-zivota/">Rieka Života</a></div><div class="chordwp-container">
${note('1:')}${row(chord('', 'Dnes&nbsp;chcel&nbsp;') + chord('D', 'dať'), chord('G', ''))}${row(chord('', 'čo&nbsp;mám'))}
${note('chorus: 2x')}${row(chord('e', 'Dám&nbsp;') + chord('G', 'všetko'))}${row(chord('C', 'tebe'))}${note('1')}${note('chorus 2x')}</div>`);
		expect(s.artist).toBe('Rieka Života');
		expect(formatFinal(renderIr(s.ir))).toBe('   G          D\n1. Dnes chcel dať\nčo mám\n\n      Em  G\n®: /: Dám všetko\nC\ntebe :/\n1.\n®');
	});
});

describe('capo and notes', () => {
	it('takes the capo out and keeps the chords of another version', () => {
		const [meta, body] = stripSongMeta('CAPO IV.\niná verzia: E C#m F#7\nText');
		expect(meta.capo).toBe(4);
		expect(body).toBe('E C#m F#7\nText');
	});
	it('drops a note of the original key right of the chords', () => {
		expect(stripSongMeta('D  F#m7        Originál od F\nTonight')[1]).toBe('D  F#m7\nTonight');
	});
});

describe('the songbook style', () => {
	const cases: [string, string, string][] = [
		['markers, no number for a verse sung once, the chorus again only ®',
			'R:\nC   G\ntext refrénu\n\n1. Sloha\nAm  F\ntext slohy\n\nChorus\nC   G\ntext refrénu',
			'   C   G\n®: text refrénu\n\nSloha\nAm  F\ntext slohy\n®'],
		['R. inline is the chorus mark and its repeat a reference', 'R. Prvý refrén\nC G\ntext\n\nR. Prvý refrén\ntext', '®: Prvý refrén\nC G\ntext\n®'],
		['a mark a blank line away stays with its section', '[Chorus]\n\nC G\nPrvý refrén\n\n[Chorus]\n\nPrvý refrén', '   C G\n®: Prvý refrén\n®'],
		['a different chorus is kept', '[Chorus]\nC G\nPrvý refrén\n\n[Chorus]\nAm F\nIný refrén', '   C G\n®: Prvý refrén\n\n   Am F\n®: Iný refrén'],
		['verses sung once get no numbers', '1.\nC G\nPrva sloha jedna\n\n2.\nAm F\nDruha sloha dva', 'C G\nPrva sloha jedna\n\nAm F\nDruha sloha dva'],
		['a repeated verse gets its number, the repeat only the number', '1.\nC G\nAlfa text\n\n2.\nAm F\nBeta text\n\n1.\nC G\nAlfa text', '   C G\n1. Alfa text\n\nAm F\nBeta text\n1.'],
		['an outro repeating a verse is a reference',
			'[Verse 1]\nC G\nPrvý riadok\nD Am\nDruhý riadok\n\n[Verse 2]\nF G\nIná sloha\nC Am\nIný koniec\n\n[Outro]\nC G\nPrvy riadok\nD Am\nDruhy riadok',
			'   C G\n1. Prvý riadok\nD Am\nDruhý riadok\n\nF G\nIná sloha\nC Am\nIný koniec\n1.'],
		['a chorus repeated with a changed word and /: :/ is only ®',
			'®:\nEm C\nAko sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepaľuj\n\nC G\nChcem byť oddelený, svätý pred Tebou\n\n®:\nEm C\n/: Ako sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepáľ :/',
			'   Em C\n®: Ako sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepaľuj\n\nC G\nChcem byť oddelený, svätý pred Tebou\n®'],
		['an unlabelled song: the block that comes back is the chorus',
			'G D\nTy si môj Pán a Kráľ\nTebe patrí sláva\n\nAm F\nPrvá sloha o niečom\ninom tu stojí\n\nG D\nTy si môj Pán a Kráľ\nTebe patrí sláva naveky\n\nAm F\nDruhá sloha zas\no niečom ďalšom',
			'   G D\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva\n\nAm F\nPrvá sloha o niečom\ninom tu stojí\n®\n\nAm F\nDruhá sloha zas\no niečom ďalšom'],
		['different verses stay as they are', 'Am F\nPrvá sloha o niečom\ninom tu stojí\n\nC G\nDruhá sloha je\núplne iná vec', 'Am F\nPrvá sloha o niečom\ninom tu stojí\n\nC G\nDruhá sloha je\núplne iná vec'],
		['chords alone lose dashes and repeats', 'Medzihra\nC - - G Am Am', 'Medzihra\nC  G  Am'],
		['Interlude is Medzihra', '[Interlude]\nAm G D G\nAm G D Am7', 'Medzihra\nAm  G  D  G\nAm  G  D  Am7'],
		['B. stands on its own line, a trailing ® right under its stanza', 'B. Tell me why\nC G\ntext\n\nkoniec slohy ®', 'B:\nTell me why\nC G\ntext\n\nkoniec slohy\n®'],
		['the chorus mark goes under a chord line with two chords on one beat', '®:\n  F    C  F-G\n/: Ej, slama premilá :/', '     F    C  F-G\n®: /: Ej, slama premilá :/'],
		['a bare R: after a stanza is ® right under it, the next stanza keeps no number',
			'®:\nC G\ntext refrénu\n\n2. Druhá sloha\na ešte riadok\nR:\n\n3. Tretia sloha\na posledný riadok\n\nR:',
			'   C G\n®: text refrénu\n\nDruhá sloha\na ešte riadok\n®\n\nTretia sloha\na posledný riadok\n®'],
		['Ref. alone is the chorus again', '®:\nC G\ntext refrénu\n\nPrvá sloha\nmá dva riadky\n\nRef.', '   C G\n®: text refrénu\n\nPrvá sloha\nmá dva riadky\n®'],
		['a song with marks as Karchi writes them stays as it is', '   C\n®: Vánoce, vánoce přicházejí,\nG7            C\nzpívejme přátelé\n\nG\nProč jen děda říct si nedá,\nD7             G\ntluče o stůl v předsíni\n®\n\nNaše teta peče léta\nna vánoce vánočku\n®', '   C\n®: Vánoce, vánoce přicházejí,\nG7            C\nzpívejme přátelé\n\nG\nProč jen děda říct si nedá,\nD7             G\ntluče o stůl v předsíni\n®\n\nNaše teta peče léta\nna vánoce vánočku\n®']
	];
	for (const [what, input, out] of cases) it(what, () => expect(formatFinal(input)).toBe(out));

	const chorus = '®:\nEm C\nAko sa zlato v ohni prepaľuje\nD Em\ntak Bože moje srdce v ohni prepáľ\nC G D\nJa túžim chváliť Ťa so srdcom čistým\nktoré hľadí len na Teba';
	const chorusOut = chorus.replace('®:\nEm C\n', '   Em C\n®: ');
	it('a two-line piece of the chorus without different chords becomes a reference, with changed chords stays full', () => {
		expect(formatFinal(chorus + '\n\nJa túžim chváliť Ťa so srdcom čistým\nktoré hľadí len na Teba')).toBe(chorusOut + '\n®');
		expect(formatFinal(chorus + '\n\nEm C D\nJa túžim chváliť Ťa so srdcom čistým\nEm\nktoré hľadí len na Teba')).toContain('Em C D\nJa túžim');
	});
	it('keeps a repeated chorus whose chords change, reorder or appear only at the end even in plain pasted text', () => {
		const reordered = '®:\nEm\nTemnota padá,\nC\ntemnota padá,\nG\nkeď Kráľ so svetlom\nD\nvstupuje k nám.\n\nC\nSvetlo vládne a víťazí.\n\n®:\nC\nTemnota padá,\nD\ntemnota padá,\nEm\nkeď Kráľ so svetlom,\nG\nvstupuje k nám.';
		expect(formatFinal(reordered).match(/Temnota padá/gi)).toHaveLength(4);
		const keyAtEnd = '®:\nVo viere otcov vytrváme,\ntu ťa náš spev zvelebí.\n\nD       F# Hm   G\nNebudem o milosť prosiť\n\n®:\nA           D\nVo viere otcov vytrváme,\nE              A\ntu ťa náš spev zvelebí.';
		expect(formatFinal(keyAtEnd)).toContain('A           D');
	});
	it('a one-line reminder of a longer chorus keeps its words', () => {
		expect(formatFinal(chorus + '\n\nEm\nktoré hľadí len na Teba')).toBe(chorusOut + '\n\nEm\nktoré hľadí len na Teba');
	});
	it('single lines get no verse numbers; the same words in another key keep their chords', () => {
		const shortLines = '   C G\n®: Iný refrén\n\nEm\nAký si dobrý\n\nG\nAký si dobrý';
		expect(formatFinal(shortLines)).toBe(shortLines);
		const keyChange = '   C G\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva\n\n   D A\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva';
		expect(formatFinal(keyChange)).toBe(keyChange);
	});
	it('is stable after one call', () => {
		const once = formatFinal('R. Refrén\nC G\ntext\n\nR.\n\nR.');
		expect(formatFinal(once)).toBe(once);
	});
	it('does not take [Chorus] for an inline chord', () => {
		expect(renderIr(plaintextToIr('[Verse 1]\n[C]Text\n[Chorus]\n[G]Refrén'))).toBe('[Verse 1]\nC\nText\n[Chorus]\nG\nRefrén');
	});
	it('keeps chords in place over a lyric line with an inline mark', () => {
		const out = formatFinal(renderIr(plaintextToIr('     D        F   G F\nR: Horí ti maštaľ,  horí\n     D        F   G F\n     Horí ti maštaľ,  horí')));
		expect(out.includes('D  F  G  F')).toBe(false);
		expect(out.split('Horí ti maštaľ').length - 1).toBe(2);
	});
});

describe('many songs in one paste', () => {
	it('splits at --- and reads each head', () => {
		const chunks = splitSongs('# Prvá\nAutor A\nC G\ntext\n---\n# Druhá\nAutor B\nAm F\ntext');
		expect(chunks).toHaveLength(2);
		expect(extractUploadMeta(chunks[0]!)).toEqual({ title: 'Prvá', artist: 'Autor A', body: 'C G\ntext' });
	});
	it('never takes an intro, chords, a category or a capo for the artist', () => {
		expect(extractUploadMeta('Včelín\nintro: Hm A G F#m\ntext piesne').artist).toBe('');
		expect(extractUploadMeta('Mezi horami\nludovka\nMezi horami mezi doly').artist).toBe('');
		for (const bad of ['intro: Hm A G F#m', 'A, Hm, E, A', 'ludovka', 'capo VIII', 'Medzihra']) {
			expect(extractUploadMeta(`Pieseň\n${bad}\ntext piesne`).artist).toBe('');
		}
		expect(extractUploadMeta('Pieseň\nModus\ntext piesne').artist).toBe('Modus');
	});
	it('without a head takes the first sung line for the title', () => {
		expect(extractUploadMeta('C G\nPrvý spievaný riadok\nďalší').title).toBe('Prvý spievaný riadok');
	});
	it('does not take Czech without diacritics for English', () => {
		expect(detectLanguage('Mezi horami mezi doly jako ptak')).toBe('cz');
	});
});

describe('recordings', () => {
	it('knows a recording link', () => {
		expect(isAudioUrl('https://chordify.net/chords/rods-voda')).toBe(true);
		expect(isAudioUrl('https://youtu.be/OcNqw9Xc5sg')).toBe(true);
		expect(isAudioUrl('https://www.supermusic.cz/piesen.php?idpiesne=1')).toBe(false);
	});
	it('writes the service\'s ChordPro in the songbook style, keeps B and H', () => {
		const song = fromResult({ chordpro: '[G] [D]\n\n®:\n[G]Ježiš, si [D]Kráľ\n\n[Em]Prvá sloha [C]tu\n\n®:\n[G]Ježiš, si [D]Kráľ\n\n/: [B]Volám [H]Abba :/ 4x\n', capo: 2 });
		expect(song).toMatchObject({
			ok: true, capo: 2,
			content: 'G  D\n\n   G         D\n®: Ježiš, si Kráľ\n\nEm         C\nPrvá sloha tu\n®\n\n   B     H\n/: Volám Abba :/ 4x'
		});
	});
	it('keeps a word the service is not sure of as a word, and a chorus sung again as ®', () => {
		const song = fromResult({ chordpro: '[G]Ráno ti [C]spievam\n\n®:\n[D]Ty si môj [G][dom?]\n\nVečer ťa chválim\n\n®\n' });
		expect(song).toMatchObject({ content: 'G       C\nRáno ti spievam\n\n   D         G\n®: Ty si môj [dom?]\n\nVečer ťa chválim\n®' });
	});
});

describe('what a model writes from a songbook photo', () => {
	it('reads tags, the performer, category, source, a video and notes out of a song', () => {
		const [f, rest] = takeFields('# Loď\nKapucíni\nTagy: radostná; pokojná\nKategória: Ľudovky\nZdroj: Godzone spevník, s. 12\nYouTube: https://youtu.be/ATzOE3-6BAY\nC\nla\n\nNoty:\nX:1\nK:G\nGABc\n\nR: G\nlu');
		expect(f).toEqual({ tags: ['radostná', 'pokojná'], artist: '', category: 'Ľudovky', source: 'Godzone spevník, s. 12', youtube: 'https://youtu.be/ATzOE3-6BAY', abc: 'X:1\nK:G\nGABc' });
		expect(rest).toBe('# Loď\nKapucíni\nC\nla\n\nR: G\nlu');
		expect(takeFields('# A\nInterpret: Pokáč\nC\nla')[0].artist).toBe('Pokáč');
	});
	it('does not take "Autor:" or "Rytmus:" for the performer', () => {
		expect(extractUploadMeta('# Milión žien\nAutor: Slavomír Horov\nD\nMilión žien').artist).toBe('');
		expect(extractUploadMeta('# 26\nRytmus: 4/4, ♩=90\nC\nla').artist).toBe('');
	});
	it('keeps the name of an intro over its chords', () => {
		expect(formatFinal('Predohra: G C D G\n\nG       C\nDlho som blúdil')).toBe('Predohra\nG  C  D  G\n\nG       C\nDlho som blúdil');
	});
	it('keeps chords without words on one line with their name and repeat', () => {
		const of = (t: string) => formatFinal(renderIr(plaintextToIr(`${t}\n\n[G]Dlho som [C]blúdil`))).split('\n\n')[0];
		expect(of('[Em] [A] (4x)')).toBe('Em  A  4x');
		expect(of('/: [Em] [A] :/')).toBe('Em  A  2x');
		expect(of('Predohra: [Em] [A] (2x)')).toBe('Predohra\nEm  A  2x');
		expect(of('[Em]Tu [A]som (4x)')).toBe('Em A\nTu som (4x)');
	});
	it('reads a lone chord before the chorus and a chord in brackets after a line', () => {
		const song = formatFinal(renderIr(plaintextToIr('Spievala [G]Glóriu. [D] ([D7])\n\n[C7]\n\nR: [F]Kométa [C]z neba')), true);
		expect(song).toBe('         G       D (D7)\nSpievala Glóriu.\n\nC7\n\n   F      C\n®: Kométa z neba');
	});
	it('reads a chord with another to choose, and C#m5b', () => {
		const song = formatFinal(renderIr(plaintextToIr('[G(C)]Búcham na bránu\n[Hm (H)]čo to hráš\n[C#m5b]denne')), true);
		expect(formatFinal(renderIr(plaintextToIr('[G(C)]Búcham')), true)).toBe('G (C)\nBúcham');
		expect(song).toBe('G (C)\nBúcham na bránu\nHm (H)\nčo to hráš\nC#m5b\ndenne');
	});
	it('keeps the / between two groups of chords on their line', () => {
		expect(formatFinal(renderIr(plaintextToIr('[F#m] [A] / [F#m] [A] [H]\n\n[G]Spievam')), true)).toBe('F#m  A  /  F#m  A  H\n\nG\nSpievam');
	});
	it('keeps a chorus whose chords to choose changed places', () => {
		const song = '®: [G (D)]Nad týmto miestom [C (A)]znie nová pieseň\n\nsloha o [G]niečom\n\n®: [G (A)]Nad týmto miestom [C (D)]znie nová pieseň';
		expect(formatFinal(renderIr(plaintextToIr(song)), true).match(/Nad týmto/g)).toHaveLength(2);
	});
	it('keeps a chorus with the same words and chords in another order', () => {
		const song = '®: [G]Nad týmto miestom [C]znie nová pieseň\n\nsloha o [G]niečom\n\n®: [C]Nad týmto miestom [G]znie nová pieseň';
		expect(formatFinal(renderIr(plaintextToIr(song)), true).match(/Nad týmto/g)).toHaveLength(2);
	});
	it('keeps an unsure word at the start of a line in its verse', () => {
		const song = fromResult({ chordpro: 'Na konci bola [Em]svadba,\n[C][pani?] do [Em]postele', capo: 0 });
		expect(song).toMatchObject({ content: 'Em\nNa konci bola svadba,\nC          Em\n[pani?] do postele'.replace('Em\nNa', '              Em\nNa') });
	});
	it('keeps a chorus of a photo whose words change, and does not tear a word under crowded chords', () => {
		const song = '®: [G]Nad týmto miestom znie\nnová pieseň [D]nádeje\n\n®: [G]Nad Slovenskom znie\nnová pieseň [D]nádeje';
		expect(formatFinal(renderIr(plaintextToIr(song)), true)).toContain('Nad Slovenskom znie');
		const key = '®: Vo viere otcov vytrváme\n\nNebudem o milosť prosiť\n\n®: Vo [A]viere otcov [D]vytrváme';
		expect(formatFinal(renderIr(plaintextToIr(key)), true)).toMatch(/A +D\n®: Vo viere/);
		expect(renderIr(plaintextToIr('[C]J[(D)]e[Em]šu[D/H]a, [G]Pán'))).toBe('C (D) Em D/H G\nJešua,       Pán');
	});
	it('parts songs at "# Title" also where others are parted by ---, and drops code fences', () => {
		expect(splitSongs('```\n# A\nC\nla la\n# B\nG\nlu lu\n---\n# C\nD\nli li\n```')).toEqual(['# A\nC\nla la', '# B\nG\nlu lu', '# C\nD\nli li']);
	});
});

describe('the YouTube video of a song', () => {
	const page = (videos: [string, string, string][]) => videos.map(([id, title, ch]) =>
		`"videoRenderer":{"videoId":"${id}","thumbnail":{},"title":{"runs":[{"text":${JSON.stringify(title)}}]},"longBylineText":{"runs":[{"text":${JSON.stringify(ch)}}]}}`).join(',');
	it('reads each video of a search page with its name and channel', () => {
		expect(youtubeResults(page([['ATzOE3-6BAY', 'Kapucíni&Stanley -Milión žien.mpg', 'Gabriela Š.']]))).toEqual([{ id: 'ATzOE3-6BAY', title: 'Kapucíni&Stanley -Milión žien.mpg', channel: 'Gabriela Š.' }]);
	});
	it('takes a video only with the song in its name and the artist in its name or channel', () => {
		const v = (title: string, channel = '') => ({ id: 'x', title, channel });
		expect(videoFits(v('Kapucíni&Stanley -Milión žien.mpg'), 'Milión žien', 'Kapucíni & Stanley')).toBe(true);
		expect(videoFits(v('Údel', 'Kapucíni a Stanley'), 'Šaman', 'Kapucíni & Stanley')).toBe(false);
		expect(videoFits(v('Pokáč - 26 (oficiální video)', 'Pokáč'), '26', 'Pokáč')).toBe(true);
		expect(videoFits(v('26 let', 'Kabát'), '26', 'Pokáč')).toBe(false);
		// the title only in the channel's name, or no artist to check, is not this song
		expect(videoFits(v('Najkrajšie piesne', 'Milión žien Kapucíni'), 'Milión žien', 'Kapucíni & Stanley')).toBe(false);
		expect(videoFits(v('Kapucíni&Stanley -Milión žien.mpg'), 'Milión žien', '')).toBe(false);
	});
});
