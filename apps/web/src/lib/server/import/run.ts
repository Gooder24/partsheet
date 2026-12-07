// One import run: text, links or a file in, songs "na kontrolu" out, with progress told as it goes
// (php/subpage/import_process.php on the old site). An import never makes a finished public song: each one is a
// draft its owner looks over in the editor. A run goes on to the end even when the page that started it closes.
import { detectDifficulty, detectLanguage, renderIr } from './chords.ts';
import { formatFinal } from './format.ts';
import { isAudioFile, isAudioUrl, submitAudio, waitAudio } from './audio.ts';
import { songFromUrl, youtubeSearch } from './sources.ts';
import { cleanTitle, extractUploadMeta, plaintextToIr, splitKnownTitles, splitSongs, stripSongMeta, titleLooksTruncated, tokens } from './text.ts';
import { all } from '../db.ts';
import { saveSong, type SongEdit } from '../edit.ts';
import type { User } from '../auth.ts';

export type ImportEvent =
	| { status: 'progress'; label: string }
	| { status: 'info'; label: string }
	| { status: 'saved'; id: number; title: string; artist: string | null }
	| { status: 'duplicate'; id: number; title: string }
	| { status: 'error'; error: string }
	| { status: 'complete'; saved: number };

export type ImportInput = { mode: 'text'; text: string } | { mode: 'link'; urls: string[] } | { mode: 'file'; file: File };
export type ImportOptions = { private: boolean; youtube: boolean };

type Draft = { title: string; artist: string; content: string; capo?: number; difficulty?: SongEdit['difficulty']; youtube?: string; noSearch?: boolean };

const YOUTUBE = /^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/;

/** A song with the same title and artist is already there (as the sync treats copies). */
function existing(title: string, artist: string): { id: number; title: string } | undefined {
	const key = tokens(`${title} | ${artist}`).join(' ');
	return all<{ id: number; title: string; artist: string | null }>('SELECT id, title, artist FROM songs')
		.find((s) => tokens(`${s.title} | ${s.artist ?? ''}`).join(' ') === key);
}

/** Text in a file is UTF-8, or an old Windows export in CP1250. */
export function decodeText(bytes: Uint8Array): string {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1250').decode(bytes);
	}
}

export async function* runImport(user: User, input: ImportInput, opt: ImportOptions): AsyncGenerator<ImportEvent> {
	let saved = 0;
	const known = () => all<{ name: string }>('SELECT name FROM tags').map((t) => t.name.toLowerCase());

	// the last steps of every source: a clean title, no copies, a YouTube link, saved as a draft
	async function* finish(d: Draft, nr: string): AsyncGenerator<ImportEvent> {
		const title = cleanTitle(d.title).trim() || 'Bez názvu';
		let artist = d.artist.trim();
		if (titleLooksTruncated(title)) {
			yield { status: 'error', error: `${nr}Preskočený rozbitý názov: ${title}` };
			return;
		}
		// 4334.sk names the album, often called as its title song: that is no artist
		if (titleLooksTruncated(artist) || artist.toLowerCase() === title.toLowerCase()) artist = '';
		const copy = existing(title, artist);
		if (copy) {
			yield { status: 'duplicate', id: copy.id, title: copy.title };
			return;
		}
		let youtube = d.youtube && YOUTUBE.test(d.youtube) ? d.youtube : '';
		if (!youtube && opt.youtube && !d.noSearch) {
			yield { status: 'progress', label: `▶️ ${nr}YouTube — ${title}` };
			youtube = await youtubeSearch(title, artist);
		}
		yield { status: 'progress', label: `💾 ${nr}Ukladám — ${title}` };
		try {
			const id = saveSong(user, {
				title, artist: artist || null, content: d.content, needsReview: true, public: !opt.private,
				difficulty: d.difficulty ?? detectDifficulty(d.content), instruments: [], tags: [], youtube: youtube || null, nsfw: false,
				capo: Math.min(11, Math.max(0, d.capo ?? 0))
			});
			saved++;
			yield { status: 'saved', id, title, artist: artist || null };
		} catch (e) {
			yield { status: 'error', error: `${nr}Uloženie zlyhalo: ${e instanceof Error ? e.message : String(e)}` };
		}
	}

	// one piece of text: head (title, artist), capo and the like out, the songbook's style
	async function* fromText(chunk: string, nr: string): AsyncGenerator<ImportEvent> {
		const meta = extractUploadMeta(chunk, known());
		const [songMeta, body] = stripSongMeta(meta.body);
		if (body.trim() === '') {
			yield { status: 'error', error: `${nr}Preskočená pieseň bez textu: ${meta.title}` };
			return;
		}
		yield { status: 'progress', label: `🔄 ${nr}Formátujem — ${meta.title || 'pieseň'}` };
		const content = formatFinal(renderIr(plaintextToIr(body), detectLanguage(body) === 'en'));
		yield* finish({ title: meta.title, artist: meta.artist, content, capo: songMeta.capo, difficulty: songMeta.difficulty || undefined }, nr);
	}

	async function* fromSongs(raw: string): AsyncGenerator<ImportEvent> {
		if (raw.trim() === '') {
			yield { status: 'error', error: 'Prázdny text.' };
			return;
		}
		yield { status: 'progress', label: '🔍 Hľadám piesne v texte…' };
		const chunks = splitKnownTitles(splitSongs(raw), all<{ title: string }>('SELECT title FROM songs').map((s) => s.title));
		yield { status: 'info', label: `Nájdené piesne: ${chunks.length}` };
		for (const [i, chunk] of chunks.entries()) yield* fromText(chunk, chunks.length > 1 ? `(${i + 1}/${chunks.length}) ` : '');
	}

	async function* fromRecording(job: { id: string } | { error: string }, nr: string, fallbackTitle: string, fromFile: boolean): AsyncGenerator<ImportEvent> {
		if ('error' in job) {
			yield { status: 'error', error: nr + job.error };
			return;
		}
		// waitAudio tells its progress through a callback; it comes out here as events, every two seconds
		const labels: string[] = [];
		let wake: () => void = () => {};
		let done = false;
		const result = waitAudio(job.id, (l) => {
			labels.push(l);
			wake();
		}).finally(() => {
			done = true;
			wake();
		});
		while (!done || labels.length) {
			if (!labels.length) await new Promise<void>((r) => (wake = r));
			while (labels.length) yield { status: 'progress', label: `🎧 ${nr}${labels.shift()}` };
		}
		const song = await result;
		if (!song.ok) {
			yield { status: 'error', error: nr + song.error };
			return;
		}
		if (song.note) yield { status: 'info', label: nr + song.note };
		// a recording from a file is mostly one's own song: a search would find someone else's video
		yield* finish({ title: song.title || fallbackTitle, artist: song.artist, content: song.content, capo: song.capo, youtube: song.youtube, noSearch: fromFile }, nr);
	}

	if (input.mode === 'text') yield* fromSongs(input.text);
	else if (input.mode === 'file') {
		const { file } = input;
		if (isAudioFile(file.name)) {
			yield { status: 'progress', label: '🎧 Posielam nahrávku…' };
			yield* fromRecording(await submitAudio({ file }), '', file.name.replace(/\.[^.]+$/, ''), true);
		} else if (/\.pdf$/i.test(file.name)) {
			yield { status: 'error', error: 'PDF spevník Partsheet zatiaľ nečíta. Skopíruj z neho text piesní a vlož ho do Textu.' };
		} else yield* fromSongs(decodeText(new Uint8Array(await file.arrayBuffer())));
	} else {
		const urls = [...new Set(input.urls)];
		const bad = urls.find((u) => !/^https?:\/\//i.test(u));
		if (!urls.length || bad) yield { status: 'error', error: `Neplatný odkaz: ${bad ?? ''}` };
		else {
			// recordings take minutes: all of them are queued at once, so asus works without a pause
			const jobs = new Map(await Promise.all(urls.filter(isAudioUrl).map(async (u) => [u, await submitAudio({ url: u })] as const)));
			for (const [i, url] of urls.entries()) {
				const nr = urls.length > 1 ? `(${i + 1}/${urls.length}) ` : '';
				const job = jobs.get(url);
				if (job) {
					yield* fromRecording(job, nr, '', false);
					continue;
				}
				yield { status: 'progress', label: `🔗 ${nr}Otváram odkaz…` };
				const song = await songFromUrl(url);
				if (!song.ok) yield { status: 'error', error: nr + song.error };
				else yield* finish({ title: song.title, artist: song.artist, content: song.content }, nr);
			}
		}
	}
	yield { status: 'complete', saved };
}
