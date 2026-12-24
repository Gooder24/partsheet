// What the feature specs check with: the first thing that does not hold ends the run with its words.
export const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};
export const rovne = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}:\n  je   ${JSON.stringify(a)}\n  malo ${JSON.stringify(b)}`);
