// Keys of neighbouring songs: how far apart they are, and a small move that makes the change smooth.
const VYSKA: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, B: 10, Hb: 10, H: 11, Cb: 11 };
// as the engine writes a transposed chord, so stepsTo (lib/key.ts) finds the key again
const MENO = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];
const citaj = (k: string) => {
	const mol = k.endsWith('m'), vyska = VYSKA[mol ? k.slice(0, -1) : k];
	return vyska === undefined ? null : { vyska, mol };
};

/** 0 the same or the relative key, 1 a fourth, a fifth or a whole tone, 2 a semitone, 3 a third, 4 a tritone. */
export function skok(a: string | null | undefined, b: string | null | undefined): number {
	const x = a && citaj(a), y = b && citaj(b);
	if (!x || !y) return 0;
	const dur = (z: { vyska: number; mol: boolean }) => (z.mol ? z.vyska + 3 : z.vyska) % 12;
	const d = Math.abs(dur(x) - dur(y));
	return [0, 2, 1, 3, 3, 1, 4][Math.min(d, 12 - d)];
}

/** The key `s` semitones higher. */
export function posun(k: string, s: number): string {
	const x = citaj(k);
	return x ? MENO[(x.vyska + s + 12) % 12] + (x.mol ? 'm' : '') : k;
}

/** The key to play `b` in after `a`: its own, or one at most a whole tone away when that removes a jump. */
export function nadviaz(a: string | null | undefined, b: string | null): string | null {
	if (!a || !b || skok(a, b) < 3) return b;
	for (const s of [-1, 1, -2, 2]) if (skok(a, posun(b, s)) <= 1) return posun(b, s);
	return b;
}
