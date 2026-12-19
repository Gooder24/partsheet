// Songs from photos of a songbook. spevnik-audio on asus (services/spevnik-audio/fotka.py) has Claude Opus read one
// photo and answers with text: "# Title", "Autor:", "Capo 2", chords in the words ([G]slovo), songs parted by ---.
import { audioBase } from './audio.ts';

/** What the reader calls a song that began on the page before. */
const GOES_ON = /^#\s*\(pokračovanie\)\s*\n?/iu;

export async function readPhoto(file: File): Promise<{ text: string } | { error: string }> {
	try {
		const res = await fetch(`${audioBase()}/fotka`, {
			method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: await file.arrayBuffer(), signal: AbortSignal.timeout(240_000)
		});
		const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
		if (!res.ok) return { error: res.status < 500 && j.error ? j.error : `Fotku sa nepodarilo prečítať (${j.error ?? `HTTP ${res.status}`}). Skús to o chvíľu znova.` };
		return j.text?.trim() ? { text: j.text.trim() } : { error: 'Na fotke nie je pieseň s textom.' };
	} catch (e) {
		return { error: `Služba na čítanie fotiek neodpovedá (${e instanceof Error ? e.message : String(e)}).` };
	}
}

/** Does the photo start in the middle of a song whose beginning was not read (the first photo, or after null)? */
export const startsMidSong = (texts: (string | null)[], i: number) => GOES_ON.test(texts[i] ?? '') && !texts[i - 1];

/** A file's name as part of a title: "strana 3 - sken.jpg" must not read as a title and an artist. */
const plainName = (name: string) => name.replace(/\.\w{2,5}$/, '').replace(/[-–—:]/g, ' ').replace(/\s+/g, ' ').trim();

/** The texts of photos in page order as one paste: a song that goes on from the photo before is joined to it. null is a
 *  photo that was not read: what follows it does not belong to the song before it and is named after its own photo. */
export function joinPhotos(texts: (string | null)[], names: string[] = []): string {
	const songs: string[] = [];
	for (const [i, text] of texts.entries()) {
		if (text === null) continue;
		const alone = startsMidSong(texts, i);
		for (const part of text.split(/^\s*---+\s*$/m).map((p) => p.trim()).filter(Boolean)) {
			if (GOES_ON.test(part) && alone) songs.push(`# Pokračovanie (${plainName(names[i] ?? '') || `fotka ${i + 1}`})\n${part.replace(GOES_ON, '')}`);
			else if (GOES_ON.test(part) && songs.length) songs.push(`${songs.pop()}\n\n${part.replace(GOES_ON, '').trim()}`);
			else songs.push(part);
		}
	}
	return songs.join('\n---\n');
}
