// Notes from a recording: spevnik-audio on asus (the service the import uses) splits off the voice and gives back the
// notes, words, beats and chords it hears; lib/notes/melody.ts writes them as a tune in the editor.
import type { Melody } from '#lib/notes/melody.ts';
import { audioBase, submitAudio } from './import/audio.ts';

export const MAX_RECORDING = 50 * 2 ** 20;

export type Heard =
	| { state: 'waiting'; label: string; part: number }
	| { state: 'done'; melody: Melody }
	| { state: 'error'; error: string };

export const isJobId = (id: string | null): id is string => !!id && /^[0-9a-f]{32}$/.test(id);
export const listen = (what: { url: string } | { file: File }) => submitAudio(what, true);

type Job = { state?: string; step?: number; total?: number; label?: string; position?: number; error?: string; result?: { chordpro?: string; melody?: Melody | null } };

/** Where the job is; once done, what was heard. */
export async function heard(id: string): Promise<Heard> {
	let job: Job;
	try {
		const res = await fetch(`${audioBase()}/jobs/${id}`, { signal: AbortSignal.timeout(20_000) });
		if (res.status === 404) return { state: 'error', error: 'Služba túto nahrávku už nepozná, pamätá si ju 6 hodín. Spusti počúvanie znova.' };
		if (!res.ok) throw new Error();
		job = (await res.json()) as Job;
	} catch {
		// the service restarts or the line drops: the page asks again
		return { state: 'waiting', label: 'Čakám na službu, ktorá počúva nahrávky', part: 0 };
	}
	if (job.state === 'error') return { state: 'error', error: `Nahrávku sa nepodarilo vypočuť (${job.error ?? 'bez udania dôvodu'}).` };
	if (job.state === 'done') {
		const melody = job.result?.melody;
		if (!melody?.notes?.length) return { state: 'error', error: 'V nahrávke som nepočul spev, z ktorého by boli noty.' };
		return { state: 'done', melody: { ...melody, text: job.result?.chordpro ?? '' } };
	}
	const total = job.total || 6;
	return job.state === 'running'
		? { state: 'waiting', label: job.label ?? '', part: Math.min(0.95, (job.step ?? 0) / (total + 1)) }
		: { state: 'waiting', label: job.position ? `Čakám v poradí, predo mnou ${job.position}` : 'Čakám v poradí', part: 0 };
}
