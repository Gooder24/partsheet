<script lang="ts">
	// The heligónka's table as Slovak players read it: a row for each row of buttons (II is the outer one), the basses,
	// the way the bellows go and the words. Two numbers in one place are two buttons at once, the tune on top.
	import type { Col, HeliBar } from './buttons.ts';
	import { rows, textWidth } from './rows.ts';
	import { QUARTER } from './tune.ts';

	let { bars, label }: { bars: HeliBar[]; label: string } = $props();

	let width = $state(0);
	const LEAD = 34;
	const words = $derived(bars.some((b) => b.slots.some((s) => s.lyric)));
	const top = $derived(bars.some((b) => b.ending) ? 20 : 2);
	const ROW = 38;
	const y = $derived({ II: top, I: top + ROW, bas: top + ROW * 2, mech: top + ROW * 2 + 26, text: top + ROW * 2 + 48 });
	const foot = $derived(words ? y.text + 26 : y.text);

	const need = (s: Col) => Math.max(20, 12 + 13 * Math.sqrt(s.len / (QUARTER / 2)), s.lyric ? textWidth(s.lyric, 14.5) + 8 : 0, s.press.some((b) => b.n > 9) ? 26 : 0);
	const lines = $derived(width ? rows(bars, need, width - LEAD - 2, 8) : []);

	/** where the bellows go one way without turning, within one bar */
	function pulls(bar: HeliBar, xs: number[], end: number) {
		const out: { from: number; to: number; dir: 'tlak' | 'tah' }[] = [];
		bar.slots.forEach((s, i) => {
			const to = xs[i + 1] ?? end;
			const last = out.at(-1);
			if (!s.dir) { if (last) last.to = to; return; }
			if (last?.dir === s.dir) last.to = to;
			else out.push({ from: xs[i]!, to, dir: s.dir });
		});
		return out;
	}
	/** where a held note ends, between the places drawn */
	const xAt = (bar: HeliBar, xs: number[], end: number, t: number) => { const i = bar.slots.findIndex((s) => s.at >= t); return i < 0 ? end : xs[i]!; };
</script>

<div class="heli" role="img" aria-label={label} bind:clientWidth={width}>
	{#each lines as line, k (k)}
		{@const end = LEAD + line.at(-1)!.x + line.at(-1)!.w}
		<svg {width} height={foot + 2} viewBox="0 0 {width} {foot + 2}" aria-hidden="true">
			<rect class="head" x="0" y={top} width={LEAD} height={foot - top} />
			<text class="lab" x={LEAD / 2} y={y.II + 25}>II</text>
			<text class="lab" x={LEAD / 2} y={y.I + 25}>I</text>
			<text class="lab" x={LEAD / 2} y={y.bas + 18}>B</text>
			{#each [y.I, y.bas, y.mech, y.text] as at (at)}<line class="thin" x1={LEAD} x2={end} y1={at} y2={at} />{/each}
			<rect class="frame" x={LEAD} y={top} width={end - LEAD} height={foot - top} />
			{#each line as p (p.index)}
				{@const x0 = LEAD + p.x}
				{@const xs = p.xs.map((x) => x0 + x)}
				{@const xe = x0 + p.w}
				{#if p.bar.ending}<path class="ending" d="M{x0 + 1} 18V8H{xe - 6}" /><text class="small" x={x0 + 6} y="18">{p.bar.ending}.</text>{/if}
				{#each p.bar.slots as s, i (s.at)}
					{#if i && (p.bar.from + s.at) % p.bar.beat === 0}<line class="thin" x1={xs[i]!} x2={xs[i]!} y1={top} y2={y.mech} />{/if}
					{#each ['II', 'I'] as const as row (row)}
						{@const here = s.press.filter((b) => b.row === (row === 'II' ? 2 : 1))}
						{@const long = xAt(p.bar, xs, xe - 4, s.until)}
						{#each here as b, j (b.n)}
							{@const at = y[row] + (here.length > 1 ? 16 + j * 17 : 25)}
							<text class={b === s.press[0] ? 'no melody' : 'no'} x={xs[i]! + 10} y={at}>{b.n}</text>
							{#if long - xs[i]! > 34 && (p.bar.slots[i + 1]?.at ?? p.bar.len) < s.until || s.held}<line class="hold" x1={xs[i]! + 20} x2={Math.max(xs[i]! + 24, long - 5)} y1={at - 5} y2={at - 5} />{/if}
						{/each}
					{/each}
					{#if s.bass}<text class={s.bass === s.bass.toUpperCase() ? 'bass big' : 'bass'} x={xs[i]! + 10} y={y.bas + 18}>{s.bass}</text>{/if}
					{#if s.lyric}<text class="word" x={xs[i]! + 3} y={y.text + 18}>{s.lyric}</text>{/if}
				{/each}
				{#each pulls(p.bar, xs, xe) as m (m.from)}
					{@const [a, b] = m.dir === 'tlak' ? [m.from + 4, m.to - 5] : [m.to - 5, m.from + 4]}
					{@const d = m.dir === 'tlak' ? -6 : 6}
					<path class={m.dir} d="M{a} {y.mech + 11}H{b}M{b + d} {y.mech + 6}L{b} {y.mech + 11}L{b + d} {y.mech + 16}" />
				{/each}
				{#if p.bar.repeatStart}<circle cx={x0 + 5} cy={y.I - 6} r="2" /><circle cx={x0 + 5} cy={y.I + 6} r="2" />{/if}
				{#if p.bar.repeatEnd}<circle cx={xe - 6} cy={y.I - 6} r="2" /><circle cx={xe - 6} cy={y.I + 6} r="2" />{/if}
				<line class="thick" x1={xe} x2={xe} y1={top} y2={foot} />
			{/each}
		</svg>
	{/each}
</div>

<style>
	.heli { min-height: 140px; }
	svg { display: block; margin-bottom: 16px; fill: var(--toner); }
	text { font: 400 16px var(--text); }
	.head { fill: var(--toner); }
	.lab { fill: var(--papier); font-weight: 700; text-anchor: middle; }
	.frame { fill: none; stroke: var(--toner); }
	.thin { stroke: var(--linka); }
	.thick { stroke: var(--toner); stroke-width: 2; }
	.no { font-family: var(--display); font-size: 18.5px; text-anchor: middle; fill: var(--sivy); }
	.no.melody { font-weight: 700; fill: var(--toner); }
	.hold { stroke: var(--diera); stroke-width: 2; }
	.bass { text-anchor: middle; font-size: 15px; }
	.bass.big { font-weight: 700; }
	.word { font-size: 14.5px; }
	.small { font-size: 12.5px; fill: var(--sivy); }
	.ending { fill: none; stroke: var(--sivy); }
	.tlak, .tah { fill: none; stroke-width: 1.8; }
	.tlak { stroke: var(--akordy-tlac); }
	.tah { stroke: var(--tazka); }
</style>
