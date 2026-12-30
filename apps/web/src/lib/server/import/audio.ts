// Songs from a recording: a YouTube or Chordify link, or a sound file (a voice message from rehearsal). The
// chords and words are worked out by the spevnik-audio service on asus (demucs, chord recognition,
// faster-whisper, text fixed by Claude), the same one the old import used; Partsheet queues a job and waits.
// PARTSHEET_AUDIO_URL says where the service is (asus over Tailscale by default).
import { renderIr } from './chords.ts';
import { formatFinal } from './format.ts';
import { markedToIr } from './text.ts';

export const audioBase = () => (process.env.PARTSHEET_AUDIO_URL ?? 'http://asus-vivobook-x1504v:8767').replace(/\/+$/, '');

/** The sound files the service takes (AUDIO_EXT in its analyze.py). */
export const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm', 'mp4', 'amr', '3gp'];
export const isAudioFile = (name: string) => AUDIO_EXT.includes(name.split('.').pop()?.toLowerCase() ?? '');

export function isAudioUrl(url: string): boolean {
	try {
		return /(^|\.)(chordify\.net|youtube\.com|youtu\.be)$/.test(new URL(url).hostname.toLowerCase());
	} catch {
		return false;
	}
}

type Job = { state: 'queued' | 'running' | 'done' | 'error'; position?: number; step?: number; total?: number; label?: string; error?: string; result?: AudioResult };
type AudioResult = { chordpro?: string; title?: string; artist?: string; capo?: number; youtube_url?: string; note?: string };

/** Queues a link or a file, with `melody` for its sung notes too. Returns the job's id, or an error to show. */
export async function submitAudio(what: { url: string } | { file: File }, melody = false): Promise<{ id: string } | { error: string }> {
	try {
		const res = 'url' in what
			? await fetch(`${audioBase()}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: what.url, melody }), signal: AbortSignal.timeout(20_000) })
			: await fetch(`${audioBase()}/jobs?name=${encodeURIComponent(what.file.name)}${melody ? '&melody=1' : ''}`, {
					method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: what.file, signal: AbortSignal.timeout(120_000)
				});
		const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
		if (res.status !== 202 || !j.id) return { error: `Služba na nahrávky úlohu neprijala (${j.error ?? `HTTP ${res.status}`}).` };
		return { id: j.id };
	} catch (e) {
		return { error: `Služba na nahrávky neodpovedá (${e instanceof Error ? e.message : String(e)}).` };
	}
}

export type AudioSong = { ok: true; title: string; artist: string; content: string; capo: number; youtube: string; note: string } | { ok: false; error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits for the job (at most 45 minutes), telling progress every two seconds. */
export async function waitAudio(id: string, progress: (label: string) => void): Promise<AudioSong> {
	const deadline = Date.now() + 45 * 60_000;
	let fails = 0;
	while (Date.now() < deadline) {
		try {
			const res = await fetch(`${audioBase()}/jobs/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(20_000) });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const j = (await res.json()) as Job;
			fails = 0;
			if (j.state === 'done') return fromResult(j.result ?? {});
			if (j.state === 'error') return { ok: false, error: `Analýza nahrávky zlyhala: ${j.error ?? '?'}` };
			progress(j.state === 'queued' ? `Čakám vo fronte (${(j.position ?? 0) + 1}. v poradí)` : `${j.label ?? ''} (${j.step ?? 0}/${j.total ?? 5})`);
		} catch (e) {
			if (++fails >= 5) return { ok: false, error: `Spojenie so službou na nahrávky sa stratilo (${e instanceof Error ? e.message : String(e)}).` };
		}
		await sleep(2000);
	}
	return { ok: false, error: 'Analýza nahrávky trvá priveľa, skús to znova neskôr.' };
}

/** The service writes ChordPro with Slovak B/H, and [slovo?] for a word it did not hear well; the songbook's style comes from the same formatter as for text. */
export function fromResult(r: AudioResult): AudioSong {
	const content = formatFinal(renderIr(markedToIr((r.chordpro ?? '').replace(/\[([^\]\n?]+)\]/gu, '\x01$1\x01'))), true);
	if (content.trim() === '') return { ok: false, error: 'Z nahrávky sa nepodarilo získať text ani akordy.' };
	return { ok: true, title: r.title ?? '', artist: r.artist ?? '', content, capo: Number(r.capo ?? 0) || 0, youtube: r.youtube_url ?? '', note: r.note ?? '' };
}
