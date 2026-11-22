// Tempo as a word you can filter by, not only a number. The five bands are the ones music libraries for video use
// (Artlist: slow 20–70, medium-slow 70–90, medium 90–110, medium-fast 110–130, fast 130+ BPM); the number stays
// beside the word, because a band says how the song feels and the number is what a metronome needs.

export const TEMPOS = [
	{ id: 'pomale', label: 'pomalé', below: 70 },
	{ id: 'mierne-pomale', label: 'mierne pomalé', below: 90 },
	{ id: 'stredne', label: 'stredné', below: 110 },
	{ id: 'mierne-rychle', label: 'mierne rýchle', below: 130 },
	{ id: 'rychle', label: 'rýchle', below: Infinity }
] as const;

export type Tempo = (typeof TEMPOS)[number];
export type TempoId = Tempo['id'];

export const tempoBand = (bpm: number): Tempo => TEMPOS.find((t) => bpm < t.below)!;
export const tempoById = (id: string): Tempo | undefined => TEMPOS.find((t) => t.id === id);

/** "70–89 úderov za minútu" for the filter's hint. */
export function tempoRange(t: Tempo): string {
	const k = TEMPOS.indexOf(t);
	const from = k ? TEMPOS[k - 1].below : 0;
	return t.below === Infinity ? `od ${from}` : from ? `${from}–${t.below - 1}` : `do ${t.below - 1}`;
}
