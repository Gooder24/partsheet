// node scripts/import-live.ts [site…]: imports the example songs of lib/importSites.ts from the real sites (nothing is
// saved) and says what each gave. Exits 1 when a site no longer gives what the import page promises. YouTube and
// Chordify go through the recording service on asus and take minutes; name the other sites to skip them.
import { isAudioUrl, submitAudio, waitAudio } from '../apps/web/src/lib/server/import/audio.ts';
import { songFromUrl } from '../apps/web/src/lib/server/import/sources.ts';
import { type Found, PASTE_ONLY, SITES } from '../apps/web/src/lib/importSites.ts';
import { isChordLine } from '../apps/web/src/lib/server/import/chords.ts';

const wanted = process.argv.slice(2);
const pick = <T extends { id: string }>(list: T[]) => list.filter((s) => !wanted.length || wanted.includes(s.id));

async function read(url: string) {
	if (!isAudioUrl(url)) return songFromUrl(url);
	const job = await submitAudio({ url });
	return 'error' in job ? { ok: false as const, error: job.error } : waitAudio(job.id, () => {});
}

const sites = pick(SITES).map(async (site) => {
	const found = new Set<Found>();
	const errors: string[] = [];
	for (const song of await Promise.all(site.examples.map(read))) {
		if (!song.ok) {
			errors.push(song.error);
			continue;
		}
		const lines = song.content.split('\n');
		if (song.title) found.add('názov');
		if (song.artist) found.add('interpret');
		if (lines.some(isChordLine) && lines.some((l) => l.trim() !== '' && !isChordLine(l))) found.add('akordy');
		if (song.content.includes('®:')) found.add('refrén');
		if (song.capo > 0) found.add('capo');
		if (song.youtube) found.add('video');
	}
	const missing = site.gets.filter((g) => !found.has(g));
	console.log(`${missing.length || errors.length ? '✗' : '✓'} ${site.name}: ${[...found].join(', ')}${missing.length ? `; chýba ${missing.join(', ')}` : ''}${errors.length ? `; ${errors.join('; ')}` : ''}`);
	return !missing.length && !errors.length;
});
const pasteOnly = pick(PASTE_ONLY).map(async (site) => {
	const song = await songFromUrl(site.example);
	const ok = !song.ok && song.error.includes('vlož ho do Textu');
	console.log(`${ok ? '✓' : '✗'} ${site.name}: ${song.ok ? 'už sa dá čítať, patrí medzi SITES' : song.error}`);
	return ok;
});
if (!(await Promise.all([...sites, ...pasteOnly])).every(Boolean)) process.exitCode = 1;
