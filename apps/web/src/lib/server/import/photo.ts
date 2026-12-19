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

/** The texts of photos in page order as one paste: a song that goes on from the photo before is joined to it. */
export function joinPhotos(texts: string[]): string {
	const songs: string[] = [];
	for (const text of texts) {
		for (const part of text.split(/^\s*---+\s*$/m).map((p) => p.trim()).filter(Boolean)) {
			if (GOES_ON.test(part) && songs.length) songs.push(`${songs.pop()}\n\n${part.replace(GOES_ON, '').trim()}`);
			else songs.push(part);
		}
	}
	return songs.join('\n---\n');
}
