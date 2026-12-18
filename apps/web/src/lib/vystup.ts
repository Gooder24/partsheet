// The words of a plátno for a production (routes/platno/[kod]/vystup): what its address can say.

export type VystupPozadie = 'priehladne' | 'cierna' | 'zelena';
export type VystupAko = 'dole' | 'plne';
export const vystupPozadie = (s: string | null): VystupPozadie => (s === 'cierna' || s === 'zelena' ? s : 'priehladne');

/** The address for vMix, OBS or a switcher; the defaults (lower third, transparent) are left out of it. */
export function vystupAdresa(origin: string, kod: string, ako: VystupAko, pozadie: VystupPozadie): string {
	const q = new URLSearchParams();
	if (ako !== 'dole') q.set('ako', ako);
	if (pozadie !== 'priehladne') q.set('pozadie', pozadie);
	return `${origin}/platno/${kod}/vystup${q.size ? `?${q}` : ''}`;
}
