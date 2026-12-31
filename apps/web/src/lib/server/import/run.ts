// One import run: text, photos of a songbook, links or a file in, songs "na kontrolu" out, with progress told as it goes
// (php/subpage/import_process.php on the old site). An import never makes a finished public song: each one is a
// draft its owner looks over in the editor. A run goes on to the end even when the page that started it closes.
// A song the songbook has without chords gets the chords instead; one that has them is left alone.
import { lyricsOf } from '@partsheet/engine';
import { detectDifficulty, detectLanguage, isChordLine, renderIr } from './chords.ts';
import { formatFinal } from './format.ts';
import { isAudioFile, isAudioUrl, submitAudio, waitAudio } from './audio.ts';
import { joinPhotos, readPhoto, startsMidSong } from './photo.ts';
import { songFromUrl, youtubeSearch } from './sources.ts';
import { cleanTitle, extractUploadMeta, plaintextToIr, splitKnownTitles, splitSongs, stripSongMeta, takeFields, titleKey, titleLooksTruncated } from './text.ts';
import { all, one } from '../db.ts';
import { saveSong, type SongEdit } from '../edit.ts';
import { canEdit, type User } from '../auth.ts';
import { cleanAbc, notesOf, saveNotes } from '../songNotes.ts';
import { saveSource } from '../songSources.ts';
import { jeNovy } from '../ucty.ts';
import { SITE } from '#lib/web.ts';
import { barProblems, barsSummary } from '#lib/notes/bars.ts';

export type ImportEvent =
	| { status: 'progress'; label: string }
	| { status: 'info'; label: string }
	| { status: 'saved'; id: number; title: string; artist: string | null }
	| { status: 'duplicate'; id: number; title: string }
	| { status: 'source'; id: number; title: string; source: string }
	| { status: 'updated'; id: number; title: string }
	| { status: 'error'; error: string }
	| { status: 'complete'; saved: number };

export type ImportInput = { mode: 'text'; text: string } | { mode: 'link'; urls: string[] } | { mode: 'file'; file: File }
	/** artist: who sings the songs, for a songbook of one performer, which does not print it at each song */
	| { mode: 'photo'; files: File[]; artist: string };
export type ImportOptions = { private: boolean; youtube: boolean; category?: string; source?: string; onFileSent?: () => void };

type Draft = {
	title: string; artist: string; content: string; capo?: number; difficulty?: SongEdit['difficulty']; youtube?: string; noSearch?: boolean;
	tags?: string[]; abc?: string; category?: string; source?: string;
};

const YOUTUBE = /^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/;
// strip zero-width joiners/spaces and soft hyphens before splitting words (some live songs have \u200d inside words)
const fold = (s: string) => s.replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const authorOf = (text: string) => fold(/^autor\s*:\s*(.+)$/im.exec(text)?.[1] ?? '').replace(/[^a-z0-9]+/g, ' ').trim();
const lyricWords = (lyrics: string) =>
	fold(lyrics.split('\n').filter((l) => !/^(autor|hudba|text)\s*:/i.test(l.trim())).join(' '))
		.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);

function bigramStats(a: string, b: string) {
	const wa = lyricWords(a);
	const wb = lyricWords(b);
	if (!wa.length || !wb.length) return { jaccard: 0, overlap: 0, minLen: 0, waLen: wa.length, wbLen: wb.length };
	if (wa.length < 6 || wb.length < 6) {
		const sa = new Set(wa);
		const sb = new Set(wb);
		let sh = 0;
		for (const w of sa) if (sb.has(w)) sh++;
		return { jaccard: sh / (sa.size + sb.size - sh), overlap: sh / Math.min(sa.size, sb.size), minLen: Math.min(sa.size, sb.size), waLen: wa.length, wbLen: wb.length };
	}
	const ba = new Set(wa.slice(0, -1).map((w, i) => `${w} ${wa[i + 1]}`));
	const bb = new Set(wb.slice(0, -1).map((w, i) => `${w} ${wb[i + 1]}`));
	let sh = 0;
	for (const p of ba) if (bb.has(p)) sh++;
	return { jaccard: sh / (ba.size + bb.size - sh), overlap: sh / Math.min(ba.size, bb.size), minLen: Math.min(ba.size, bb.size), waLen: wa.length, wbLen: wb.length };
}

/**
 * Finds the same song already in the database: distinguishes different songs with the same or numbered title
 * ("František", "Fotky", "Rock and roll 2", "Žalm 51") by lyrics and author, while catching copies under
 * another artist or a slightly different title (e.g. "Verný Boh", "Reckless Love / Nekonečná láska").
 */
function existing(title: string, artist: string, content: string): { id: number; title: string } | undefined {
	const tk = titleKey(title);
	const ak = titleKey(artist);
	const lyr = lyricsOf(content);
	const auth = authorOf(content);
	const rows = all<{ id: number; title: string; artist: string | null; content: string; public: number; views: number }>(
		'SELECT id, title, artist, content, public, views FROM songs ORDER BY public DESC, views DESC, id');
	let best: { id: number; title: string; score: number } | undefined;
	for (const s of rows) {
		const sAuth = authorOf(s.content);
		if (auth && sAuth && auth !== sAuth) continue;
		const sameTitle = tk !== '' && titleKey(s.title) === tk;
		const st = bigramStats(lyr, lyricsOf(s.content));
		let match = false;
		if (sameTitle) {
			const stubSameArtist = (st.waLen < 4 || st.wbLen < 4) && titleKey(s.artist ?? '') === ak;
			match = stubSameArtist || st.jaccard >= 0.35 || (st.minLen >= 8 && st.overlap >= 0.65 && st.jaccard >= 0.25);
		} else {
			match = st.minLen >= 15 && st.jaccard >= 0.55;
		}
		if (!match) continue;
		const score = (s.public ? 2 : 0) + (sameTitle ? 1 : 0) + st.jaccard;
		if (!best || score > best.score) best = { id: s.id, title: s.title, score };
	}
	return best && { id: best.id, title: best.title };
}

const hasChords = (content: string) => content.split('\n').some((l) => l.trim() !== '' && isChordLine(l));

/** Text in a file is UTF-8, or an old Windows export in CP1250. */
function decodeText(bytes: Uint8Array): string {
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
		if (titleLooksTruncated(artist) || artist.toLowerCase() === title.toLowerCase()) artist = '';
		// only tags the songbook has: a tag is a choice of the choir, not a word an import makes up
		const names = new Map(all<{ name: string }>('SELECT name FROM tags').map((t) => [t.name.toLowerCase(), t.name]));
		const tags = [...new Set((d.tags ?? []).flatMap((t) => names.get(t.toLowerCase()) ?? []))];
		const unknown = (d.tags ?? []).filter((t) => !names.has(t.toLowerCase()));
		if (unknown.length) yield { status: 'info', label: `${nr}${title}: tagy, ktoré ${SITE.nazov} nemá, vynechané: ${unknown.join(', ')}` };

		// only categories the database knows
		const cats = new Map(all<{ name: string }>('SELECT name FROM categories').map((c) => [c.name.toLowerCase(), c.name]));
		const rawCat = (d.category || opt.category || '').trim();
		const category = rawCat ? cats.get(rawCat.toLowerCase()) : undefined;
		if (rawCat && !category) yield { status: 'info', label: `${nr}${title}: neznáma kategória „${rawCat}“, použitá predvolená` };
		// a source lays a second version beside someone else's song: not from an account anyone can make
		const source = jeNovy(user) ? '' : (d.source || opt.source || '').trim();
		const capo = Math.min(11, Math.max(0, d.capo ?? 0));

		async function* video(): AsyncGenerator<ImportEvent, string> {
			if (d.youtube && YOUTUBE.test(d.youtube)) return d.youtube;
			if (!opt.youtube || d.noSearch) return '';
			if (!artist) {
				yield { status: 'info', label: `${nr}${title}: bez videa, bez interpreta sa video nedá overiť` };
				return '';
			}
			yield { status: 'progress', label: `▶️ ${nr}YouTube — ${title}` };
			const found = await youtubeSearch(title, artist);
			if (!found) yield { status: 'info', label: `${nr}${title}: bez videa, žiadne z prvých na YouTube nemá v názve túto pieseň a interpreta` };
			return found;
		}

		const copy = existing(title, artist, d.content);
		if (copy) {
			const old = one<{ id: number; title: string; artist: string | null; content: string; public: number; difficulty: SongEdit['difficulty']; youtube: string | null; nsfw: number; capo: number; owner_id: number | null }>(
				'SELECT id, title, artist, content, public, difficulty, youtube, nsfw, capo, owner_id FROM songs WHERE id = ?', copy.id)!;
			const adds = !hasChords(old.content) && hasChords(d.content);
			if (adds && canEdit(user, old.owner_id)) {
				const of = (sql: string) => all<{ name: string }>(sql, old.id).map((r) => r.name);
				const youtube = old.youtube || (yield* video());
				yield { status: 'progress', label: `💾 ${nr}Dopĺňam akordy — ${old.title}` };
				try {
					saveSong(user, {
						title: old.title, artist: old.artist, content: d.content, needsReview: true, public: old.public === 1,
						difficulty: old.difficulty ?? d.difficulty ?? detectDifficulty(d.content), youtube: youtube || null, nsfw: old.nsfw === 1,
						instruments: of('SELECT i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id = ?'),
						tags: [...new Set([...of('SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = ?'), ...tags])],
						capo: Math.min(11, Math.max(0, d.capo ?? old.capo))
					}, old.id);
					if (source) saveSource(old.id, { source, title, artist: artist || null, capo, content: d.content, by: user.name });
					saved++;
					yield { status: 'updated', id: old.id, title: old.title };
				} catch (e) {
					yield { status: 'error', error: `${nr}Uloženie zlyhalo: ${e instanceof Error ? e.message : String(e)}` };
					return;
				}
			} else if (source) {
				// keep the user's existing working song untouched as primary, attach the trusted book version alongside it
				saveSource(old.id, { source, title, artist: artist || null, capo, content: d.content, by: user.name });
				yield { status: 'source', id: old.id, title: old.title, source };
			} else {
				if (adds) yield { status: 'info', label: `${nr}${old.title}: v spevníku je bez akordov, doplniť ich môže ten, kto ju pridal, alebo správca` };
				yield { status: 'duplicate', id: copy.id, title: copy.title };
			}
			yield* notes(old.id, old.title, d.abc, nr);
			return;
		}
		const youtube = yield* video();
		yield { status: 'progress', label: `💾 ${nr}Ukladám — ${title}` };
		try {
			const id = saveSong(user, {
				title, artist: artist || null, content: d.content, needsReview: true, public: !opt.private,
				difficulty: d.difficulty ?? detectDifficulty(d.content), instruments: [], tags, youtube: youtube || null, nsfw: false,
				capo, ...(category ? { category } : {})
			});
			if (source) saveSource(id, { source, title, artist: artist || null, capo, content: d.content, by: user.name });
			saved++;
			yield { status: 'saved', id, title, artist: artist || null };
			yield* notes(id, title, d.abc, nr);
		} catch (e) {
			yield { status: 'error', error: `${nr}Uloženie zlyhalo: ${e instanceof Error ? e.message : String(e)}` };
		}
	}

	// notes in ABC that came with a song: kept only when every bar fits the meter, and never over notes it has
	async function* notes(id: number, title: string, abc: string | undefined, nr: string): AsyncGenerator<ImportEvent> {
		if (!abc) return;
		const clean = cleanAbc(abc);
		const bad = clean ? barProblems(clean) : [];
		const why = !clean ? 'v zápise ABC chýba riadok K: alebo noty' : bad.length ? `nesedia takty: ${barsSummary(bad)}` : notesOf(id) ? 'pieseň už noty má' : '';
		if (why) {
			yield { status: 'info', label: `${nr}${title}: noty neuložené, ${why}` };
			return;
		}
		saveNotes(id, clean!, user.name, 'Z importu');
		yield { status: 'info', label: `${nr}${title}: noty uložené` };
	}

	// one piece of text: head (title, artist), capo and the like out, the songbook's style
	async function* fromText(chunk: string, nr: string, performer = '', exact = false): AsyncGenerator<ImportEvent> {
		const [fields, rest] = takeFields(chunk);
		const meta = extractUploadMeta(rest, known());
		const [songMeta, body] = stripSongMeta(meta.body);
		if (body.trim() === '') {
			yield { status: 'error', error: `${nr}Preskočená pieseň bez textu: ${meta.title}` };
			return;
		}
		yield { status: 'progress', label: `🔄 ${nr}Formátujem — ${meta.title || 'pieseň'}` };
		const keepExact = exact || Boolean(fields.source || opt.source);
		const content = formatFinal(renderIr(plaintextToIr(body), detectLanguage(body) === 'en'), keepExact);
		yield* unsureWords(content, meta.title, nr);
		yield* finish({
			title: meta.title, artist: fields.artist || meta.artist || performer, content, capo: songMeta.capo, difficulty: songMeta.difficulty || undefined,
			youtube: fields.youtube, tags: fields.tags, abc: fields.abc, category: fields.category, source: fields.source
		}, nr);
	}

	// the reader of photos and of recordings marks a word it is not sure of as [word?]
	function* unsureWords(content: string, title: string, nr: string): Generator<ImportEvent> {
		const unsure = [...content.matchAll(/\[([^\]\n]*)\?\]/gu)].map((m) => m[1]!.trim() || '?');
		if (unsure.length) yield { status: 'info', label: `${nr}${title}: skontroluj slová, ktoré nie sú isté: ${unsure.join(', ')}` };
	}

	async function* fromSongs(raw: string, performer = '', exact = false): AsyncGenerator<ImportEvent> {
		if (raw.trim() === '') {
			yield { status: 'error', error: 'Prázdny text.' };
			return;
		}
		yield { status: 'progress', label: '🔍 Hľadám piesne v texte…' };
		const chunks = splitKnownTitles(splitSongs(raw), all<{ title: string }>('SELECT title FROM songs').map((s) => s.title));
		yield { status: 'info', label: `Nájdené piesne: ${chunks.length}` };
		for (const [i, chunk] of chunks.entries()) yield* fromText(chunk, chunks.length > 1 ? `(${i + 1}/${chunks.length}) ` : '', performer, exact);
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
		if (song.note) yield { status: 'info', label: `${nr}${song.title || fallbackTitle}: ${song.note}` };
		yield* unsureWords(song.content, song.title || fallbackTitle, nr);
		// a recording from a file is mostly one's own song: a search would find someone else's video
		yield* finish({ title: song.title || fallbackTitle, artist: song.artist, content: song.content, capo: song.capo, youtube: song.youtube, noSearch: fromFile }, nr);
	}

	// photos are read a few at a time; the songs are saved once all are read, as one may go on to the next photo
	async function* fromPhotos(files: File[], performer: string): AsyncGenerator<ImportEvent> {
		const n = files.length;
		let read = 0;
		yield { status: 'progress', label: n > 1 ? `📷 Čítam fotky (0/${n})…` : '📷 Čítam fotku, trvá to asi 10 sekúnd…' };
		const texts: (string | null)[] = [];
		for (let i = 0; i < n; i += 3) {
			const part = await Promise.all(files.slice(i, i + 3).map(readPhoto));
			for (const [j, r] of part.entries()) {
				if ('error' in r) yield { status: 'error', error: `${n > 1 ? `Fotka ${i + j + 1} (${files[i + j]!.name}): ` : ''}${r.error}` };
				texts.push('error' in r ? null : r.text);
			}
			read += part.length;
			yield { status: 'progress', label: `📷 Čítam fotky (${read}/${n})…` };
		}
		for (const [i, f] of files.entries()) {
			if (startsMidSong(texts, i)) yield { status: 'info', label: `Fotka ${i + 1} (${f.name}) sa začína uprostred piesne a jej začiatok sa neprečítal. Uloží sa zvlášť ako Pokračovanie.` };
		}
		if (texts.some(Boolean)) yield* fromSongs(joinPhotos(texts, files.map((f) => f.name.replace(/\.[^.]+$/, ''))), performer, true);
	}

	if (input.mode === 'text') yield* fromSongs(input.text);
	else if (input.mode === 'photo') yield* fromPhotos(input.files, input.artist.trim());
	else if (input.mode === 'file') {
		const name = input.file.name;
		if (isAudioFile(name)) {
			yield { status: 'progress', label: '🎧 Posielam nahrávku…' };
			let job: { id: string } | { error: string };
			try {
				job = await submitAudio({ file: input.file });
			} finally {
				// Drop the File reference before waitAudio polls so GC can reclaim the 50 MiB buffer immediately.
				(input as { file?: File }).file = undefined;
				opt.onFileSent?.();
			}
			yield* fromRecording(job, '', name.replace(/\.[^.]+$/, ''), true);
		} else if (/\.pdf$/i.test(name)) {
			opt.onFileSent?.();
			yield { status: 'error', error: 'PDF spevník sa zatiaľ prečítať nedá. Skopíruj z neho text piesní a vlož ho do Textu.' };
		} else {
			const text = decodeText(new Uint8Array(await input.file.arrayBuffer()));
			opt.onFileSent?.();
			yield* fromSongs(text);
		}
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
				else yield* finish({ title: song.title, artist: song.artist, content: song.content, capo: song.capo, youtube: song.youtube }, nr);
			}
		}
	}
	yield { status: 'complete', saved };
}
