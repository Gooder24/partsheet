// Bars into lines: each place gets the room its number, word or length needs, and the bars of a line fill its width.

export type Placed<B> = { bar: B; index: number; x: number; w: number; xs: number[] };

/** `need` is the width a place wants, `pad` the room at the start of each bar. The last line is not stretched much. */
export function rows<S, B extends { slots: S[] }>(bars: B[], need: (s: S) => number, width: number, pad: number): Placed<B>[][] {
	const wants = bars.map((b) => b.slots.map(need));
	const natural = wants.map((w) => pad + w.reduce((a, v) => a + v, 0));
	const lines: number[][] = [];
	let used = 0;
	bars.forEach((_, i) => {
		if (!lines.length || used + natural[i]! > width) { lines.push([]); used = 0; }
		lines.at(-1)!.push(i);
		used += natural[i]!;
	});
	return lines.map((line, k) => {
		const sum = line.reduce((a, i) => a + natural[i]!, 0);
		const last = k === lines.length - 1;
		// a bar wider than the screen is squeezed into it
		const by = Math.min(width / sum, last && lines.length > 1 ? 1.25 : 1.9);
		let x = 0;
		return line.map((index) => {
			let at = pad * by;
			const xs = wants[index]!.map((w) => { const here = at; at += w * by; return here; });
			const placed = { bar: bars[index]!, index, x, w: at, xs };
			x += at;
			return placed;
		});
	});
}

/** About how wide a text is, without measuring it in the page. */
export const textWidth = (t: string, size: number) => [...t].reduce((a, c) => a + (/[ijl.,'-]/.test(c) ? 0.32 : /[mwMW]/.test(c) ? 0.86 : 0.56), 0) * size;
