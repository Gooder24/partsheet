<script lang="ts" module>
	export type Cell = { line: number; text: string; melody: boolean };
	export type Slot = { at: number; len: number; cells: Cell[]; held?: boolean; lyric?: string; chord?: string };
	export type Bar = { slots: Slot[]; len: number; from: number; beat: number; repeatStart?: boolean; repeatEnd?: boolean; end?: boolean; ending?: string };
</script>

<script lang="ts">
	// A tab: chords, one line per string with the fret on it, the rhythm as stems and beams under the lines, the words.
	// With one line and no strings it is a row of numbers, as the mouth organ is written.
	import { rows, textWidth } from './rows.ts';
	import { QUARTER } from './tune.ts';

	let { bars, names, label }: { bars: Bar[]; names: readonly string[]; label: string } = $props();

	let width = $state(0);
	const GAP = 14;
	const LEAD = $derived(names.length > 1 ? 20 : 4);
	const top = $derived(bars.some((b) => b.ending) ? 40 : 26);
	const bottom = $derived(top + (names.length - 1) * GAP);
	const stem = $derived(bottom + 12);
	const words = $derived(bars.some((b) => b.slots.some((s) => s.lyric)));
	const height = $derived(stem + 24 + (words ? 22 : 0));

	const need = (s: Slot) => Math.max(
		17, 13 + 13 * Math.sqrt(s.len / (QUARTER / 2)),
		s.lyric ? textWidth(s.lyric, 14.5) + 7 : 0, s.chord ? textWidth(s.chord, 15) + 9 : 0,
		...s.cells.map((c) => textWidth(c.text, 15) + 8)
	);
	const lines = $derived(width ? rows(bars, need, width - LEAD - 2, 13) : []);

	/** flags of a length: an eighth one, a sixteenth two; dotted and triplet lengths too */
	const triplet = (len: number) => len % 105 !== 0;
	const flags = (len: number) => { const l = triplet(len) ? len * 1.5 : len; return l < 210 ? 3 : l < 420 ? 2 : l < QUARTER ? 1 : 0; };
	const dotted = (len: number) => { for (let l = QUARTER * 4; l >= 105; l /= 2) if (len === l * 1.5) return true; return false; };

	type Beam = { x1: number; x2: number; y: number };
	/** Beams join the short notes of one beat; a short note alone gets a stub. */
	function beams(bar: Bar, xs: number[]): { beams: Beam[]; threes: number[] } {
		const out: Beam[] = [];
		const threes: number[] = [];
		const groups: number[][] = [];
		let beat = -1;
		bar.slots.forEach((s, i) => {
			const here = Math.floor((bar.from + s.at) / bar.beat);
			if (!s.cells.length || !flags(s.len)) { beat = -1; return; }
			if (here !== beat) groups.push([]);
			beat = here;
			groups.at(-1)!.push(i);
		});
		for (const g of groups) {
			if (g.some((i) => triplet(bar.slots[i]!.len))) threes.push((xs[g[0]!]! + xs[g.at(-1)!]!) / 2);
			for (let level = 1; level <= 3; level++) {
				const y = stem + 14 - (level - 1) * 4;
				g.forEach((i, k) => {
					if (flags(bar.slots[i]!.len) < level) return;
					const next = g[k + 1];
					const joined = next !== undefined && flags(bar.slots[next]!.len) >= level;
					const before = k > 0 && flags(bar.slots[g[k - 1]!]!.len) >= level;
					if (joined) out.push({ x1: xs[i]!, x2: xs[next]!, y });
					else if (!before) out.push(k > 0 ? { x1: xs[i]! - 6, x2: xs[i]!, y } : { x1: xs[i]!, x2: xs[i]! + 6, y });
				});
			}
		}
		return { beams: out, threes };
	}
</script>

<div class="taby" role="img" aria-label={label} bind:clientWidth={width}>
	{#each lines as line, k (k)}
		{@const end = LEAD + line.at(-1)!.x + line.at(-1)!.w}
		<svg {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true">
			{#if names.length > 1}
				{#each names as name, i (i)}
					<text class="name" x="0" y={top + i * GAP + 4}>{name}</text>
					<line class="string" x1={LEAD - 6} x2={end} y1={top + i * GAP} y2={top + i * GAP} />
				{/each}
				<line class="bar" x1={LEAD - 6} x2={LEAD - 6} y1={top} y2={bottom} />
			{/if}
			{#each line as p (p.index)}
				{@const x0 = LEAD + p.x}
				{@const xs = p.xs.map((x) => x0 + x)}
				{@const xe = x0 + p.w}
				{@const drawn = beams(p.bar, xs)}
				{@const a = names.length > 1 ? top : top - 9}
				{@const z = names.length > 1 ? bottom : bottom + 9}
				{#if p.bar.repeatStart}
					<line class="thick" x1={x0 - 5} x2={x0 - 5} y1={a} y2={z} />
					<circle cx={x0 + 1} cy={(a + z) / 2 - 6} r="2" /><circle cx={x0 + 1} cy={(a + z) / 2 + 6} r="2" />
				{/if}
				{#if p.bar.ending}
					<path class="ending" d="M{x0} 22V12H{xe - 6}" /><text class="name" x={x0 + 5} y="23">{p.bar.ending}.</text>
				{/if}
				{#each p.bar.slots as s, i (s.at)}
					{#if s.chord}<text class="chord" x={xs[i]! - 4} y={top - 12}>{s.chord}</text>{/if}
					{#each s.cells as c (c.line)}
						{@const t = s.held ? `(${c.text})` : c.text}
						{@const w = textWidth(t, 14) + 4}
						<rect class="gap" x={xs[i]! - w / 2} y={top + c.line * GAP - 7} width={w} height="14" />
						<text class={c.melody && !s.held ? 'fret melody' : 'fret'} x={xs[i]!} y={top + c.line * GAP + 6}>{t}</text>
					{/each}
					{#if s.cells.length && s.len < QUARTER * 4}
						<line class="stem" x1={xs[i]!} x2={xs[i]!} y1={s.len >= QUARTER * 2 ? stem + 7 : stem} y2={stem + 14} />
						{#if dotted(s.len)}<circle cx={xs[i]! + 5} cy={stem + 9} r="1.6" />{/if}
					{/if}
					{#if s.lyric}<text class="word" x={xs[i]! - 4} y={stem + 34}>{s.lyric}</text>{/if}
				{/each}
				{#each drawn.beams as b, i (i)}<line class="beam" x1={b.x1} x2={b.x2} y1={b.y} y2={b.y} />{/each}
				{#each drawn.threes as x, i (i)}<text class="three" {x} y={stem + 25}>3</text>{/each}
				{#if p.bar.repeatEnd}
					<circle cx={xe - 11} cy={(a + z) / 2 - 6} r="2" /><circle cx={xe - 11} cy={(a + z) / 2 + 6} r="2" />
				{/if}
				{#if p.bar.repeatEnd || p.bar.end}<line class="bar" x1={xe - 6} x2={xe - 6} y1={a} y2={z} />{/if}
				<line class={p.bar.repeatEnd ? 'thick' : 'bar'} x1={xe - 1} x2={xe - 1} y1={a} y2={z} />
			{/each}
		</svg>
	{/each}
</div>

<style>
	.taby { min-height: 120px; }
	svg { display: block; margin-bottom: 14px; fill: var(--toner); overflow: visible; }
	text { font: 400 15px var(--text); }
	.name { font-size: 12.5px; fill: var(--sivy); }
	.string { stroke: var(--diera); stroke-width: 1; }
	.bar { stroke: var(--toner); stroke-width: 1; }
	.thick { stroke: var(--toner); stroke-width: 3; }
	.gap { fill: var(--papier); }
	/* the display face: the text face has a slashed zero, which the string runs through */
	.fret { font-family: var(--display); font-size: 18px; text-anchor: middle; fill: var(--sivy); }
	.fret.melody { font-weight: 700; fill: var(--toner); }
	.chord { font-weight: 700; fill: var(--akordy-tlac); }
	.stem { stroke: var(--toner); stroke-width: 1.2; }
	.beam { stroke: var(--toner); stroke-width: 2.4; }
	.ending { fill: none; stroke: var(--sivy); }
	.three { font-size: 11px; text-anchor: middle; fill: var(--sivy); }
	.word { font-size: 14.5px; }
</style>
