import { melodyToAbc, type Melody } from '#lib/notes/melody.ts';

// Notes from a recording: spevnik-audio on asus (the same service the import tool on spevnik-import uses) separates
// the voice, finds beats, key and chords and, with melody, the sung notes. Partsheet turns those into ABC here.
const AUDIO = (process.env.SPEVNIK_AUDIO_URL ?? 'http://100.110.180.15:8767').replace(/\/$/, '');
export const MAX_RECORDING = 50 * 2 ** 20;

export type JobStatus =
	| { state: 'queued' | 'running'; step: number; total: number; label: string; position: number }
	| { state: 'done'; abc: string }
	| { state: 'error'; error: string };

const call = async (path: string, init?: RequestInit) => {
	try {
		const res = await fetch(AUDIO + path, { ...init, signal: AbortSignal.timeout(120_000) });
		return { status: res.status, body: (await res.json()) as Record<string, unknown> };
	} catch {
		return { status: 0, body: {} };
	}
};

/** Queues a recording, a YouTube link or an uploaded file. Returns the job id or a sentence for the person. */
export async function startJob(from: { url: string } | { file: File }): Promise<{ id: string } | { error: string }> {
	const r = 'url' in from
		? await call('/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: from.url, melody: true }) })
		: await call(`/jobs?melody=1&name=${encodeURIComponent(from.file.name || 'nahravka')}`, {
			method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: await from.file.arrayBuffer() });
	if (r.status === 202 && typeof r.body.id === 'string') return { id: r.body.id };
	if (!r.status) return { error: 'Služba, ktorá počúva nahrávky, teraz neodpovedá. Skús to o chvíľu.' };
	return { error: `Nahrávku sa nepodarilo prijať (${typeof r.body.error === 'string' ? r.body.error : `HTTP ${r.status}`}).` };
}

export const isJobId = (id: string | null): id is string => !!id && /^[0-9a-f]{32}$/.test(id);

/** Where the job is; once done, its melody as ABC with the song's title. */
export async function jobStatus(id: string, title: string): Promise<JobStatus> {
	const r = await call(`/jobs/${id}`);
	const b = r.body;
	if (r.status === 404) return { state: 'error', error: 'Táto úloha už nie je, služba ju po 6 hodinách zabudne. Spusti ju znova.' };
	if (!r.status || r.status >= 400) return { state: 'error', error: 'Služba, ktorá počúva nahrávky, teraz neodpovedá.' };
	if (b.state === 'error') return { state: 'error', error: `Nahrávku sa nepodarilo vypočuť (${String(b.error ?? '')}).` };
	if (b.state === 'done') {
		const melody = (b.result as { melody?: Melody | null } | undefined)?.melody;
		if (!melody?.notes?.length) return { state: 'error', error: 'V nahrávke sa nenašiel spev, z ktorého by boli noty.' };
		return { state: 'done', abc: melodyToAbc(melody, title) };
	}
	return { state: b.state === 'running' ? 'running' : 'queued', step: Number(b.step ?? 0), total: Number(b.total ?? 6),
		label: String(b.label ?? ''), position: Number(b.position ?? 0) };
}
