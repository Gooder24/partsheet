// Communities (spoločenstvá) and places (miesta) as the pages know them. A songbook or a programme belongs to one
// community and to a place, or to no place: then it is portable and goes with the community anywhere.
export const DRUHY = { kostol: 'kostol', kaplnka: 'kaplnka', klubovna: 'klubovňa', skola: 'škola', ine: 'iné miesto' } as const;
export type Druh = keyof typeof DRUHY;
export const jeDruh = (x: unknown): x is Druh => typeof x === 'string' && Object.hasOwn(DRUHY, x);
export const PRENOSNY = 'prenosný';

/** What an editor needs to ask where and whose a songbook is. */
export type Vyber = { spolocenstva: { id: number; meno: string }[]; miesta: { id: number; meno: string; druh: Druh }[]; spolocenstvo: number | null; miesto: number | null };
/** Whose and where a songbook is, as the lists show it; null for an old songbook nobody placed yet. */
export type Kam = { spolocenstvo: { id: number; meno: string }; miesto: { id: number; meno: string } | null } | null;

export const ludi = (n: number) => `${n} ${n === 1 ? 'človek' : n >= 2 && n <= 4 ? 'ľudia' : 'ľudí'}`;
export const spevnikov = (n: number) => `${n} ${n === 1 ? 'spevník' : n >= 2 && n <= 4 ? 'spevníky' : 'spevníkov'}`;
