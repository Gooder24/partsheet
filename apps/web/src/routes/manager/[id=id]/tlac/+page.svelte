<script lang="ts">
	import '#lib/ds/inde.css';
	// the letters of other languages come with this page, not a moment later: the songs are measured in them
	import '#lib/ds/pisma/ine.css';
	import { isChordLine, isRoleLine } from '@partsheet/engine';
	import Header from '#lib/components/Header.svelte';
	import { tick } from 'svelte';
	import { columns } from '#lib/columns.ts';
	import { packPages } from '#lib/pages.ts';
	import Slova from '#lib/components/Slova.svelte';
	import type { PageProps } from './$types';

	// the songbook on A4: what you see here is what the printer, or a saved PDF, gets
	let { data }: PageProps = $props();
	const book = $derived(data.book);
	const kind = $derived(data.chords ? 'Akordy' : 'Texty');
	// capo as on the song page, only on the chords sheet: playing without it is a different key
	const byline = (s: (typeof book.songs)[number]) =>
		[s.artist, data.chords && (s.capo || s.capoAlt) ? `capo ${s.capo || 'bez capa'}${s.capoAlt ? `, inak ${s.capoAlt}` : ''}` : ''].filter(Boolean).join(' · ');
	const stanzas = (lyrics: string) => lyrics.split(/\n{2,}/).map((s) => s.split('\n'));
	// two columns where it fits; chords shrink to the longest line (--n characters), lyrics wrap
	const cols = (s: (typeof book.songs)[number]) => {
		const parts = (data.chords ? columns(s.content, 48) : columns(s.lyrics)).filter((c) => c !== null);
		return { parts, n: Math.max(...parts.flatMap((c) => c.split('\n').map((l) => l.trimEnd().length)), 1) };
	};
	const sheets = $derived(book.songs.map((s) => ({ s, c: cols(s) })));
	// the readings and the prayers of a Mass are left out for whoever prints the songs (?co=piesne): only their line stays
	const slovne = (x: { modlitba?: string; telo?: unknown; text?: string }) => !data.lenPiesne && !!(x.modlitba || x.telo || x.text);
	// a programme line by line; a song that comes twice is written out the first time
	const riadky = $derived(data.polozky?.map((x, i, l) => ({ x, list: x.druh === 'piesen' && l.findIndex((y) => y.id === x.id) === i ? sheets.find((y) => y.s.id === x.id) : undefined })));

	// Fewer pages, as the old songbook: measure every song at the printed width (A4 less the @page margins in
	// app.css), let packPages reorder them, and when tighter line spacing saves a page, use it (--squeeze).
	// Until then, and with ?poradie=spevnik, the songbook's order at full spacing.
	const PAGE_MM = { width: 182, height: 267 - 3 };
	const SQUEEZE = [1, 0.95, 0.9];
	let paper: HTMLElement;
	let order = $state<number[] | null>(null);
	const printed = $derived(!data.keep && order ? order.map((i) => sheets[i]) : sheets);
	const link = (q: Record<string, string>) => '?' + new URLSearchParams({ mod: data.chords ? 'chords' : 'lyrics', ...(data.keep && !data.polozky ? { poradie: 'spevnik' } : {}), ...(data.lenPiesne ? { co: 'piesne' } : {}), ...q });
	// again after every switch between Texty, Akordy and the order: those are client-side navigations
	$effect(() => {
		const keep = data.keep;
		void data.chords, book;
		order = null;
		paper.style.removeProperty('--squeeze');
		delete paper.dataset.ready;
		(async () => {
			await tick();
			await document.fonts.ready;
			if (!keep) await pack();
			// tests and the PDF script wait for this
			paper.dataset.ready = '';
		})();
	});
	async function pack() {
		const mm = 96 / 25.4;
		const at = { width: `${PAGE_MM.width}mm`, maxWidth: 'none', padding: '0', border: '0' };
		Object.assign(paper.style, at);
		const outer = (el: Element) => (el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom)) / mm;
		// the gap below the last song on a page falls away, so a page holds one gap more
		const gap = parseFloat(getComputedStyle(paper.querySelector('.psong') ?? paper).marginBottom) / mm || 0;
		const tries = SQUEEZE.map((squeeze) => {
			paper.style.setProperty('--squeeze', String(squeeze));
			const heights = [...paper.querySelectorAll('.psong')].map(outer);
			const cover = outer(paper.querySelector('.cover')!);
			return { squeeze, pages: packPages(heights, PAGE_MM.height + gap, PAGE_MM.height + gap - cover) };
		});
		for (const k of Object.keys(at)) paper.style.removeProperty(k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));
		const fewest = Math.min(...tries.map((t) => t.pages.length));
		const best = tries.find((t) => t.pages.length === fewest)!;
		paper.style.setProperty('--squeeze', String(best.squeeze));
		order = best.pages.flat();
		await tick();
	}
</script>

<svelte:head><title>{book.name}, {kind.toLowerCase()}</title></svelte:head>

<Header mode={data.chords ? 'chords' : 'lyrics'} />
<div class="printbar">
	<a class="btn sm" href="/manager/{book.id}">{data.polozky ? 'Späť na program' : 'Späť do spevníka'}</a>
	<span class="seg" role="group" aria-label="Verzia">
		<a href={link({ mod: 'lyrics' })} aria-current={data.chords ? undefined : 'page'}>Texty</a>
		<a href={link({ mod: 'chords' })} aria-current={data.chords ? 'page' : undefined}>Akordy</a>
	</span>
	{#if !data.polozky}
		<span class="seg" role="group" aria-label="Poradie piesní">
			<a href={link({ poradie: 'strany' })} aria-current={data.keep ? undefined : 'page'}>Na čo najmenej strán</a>
			<a href={link({ poradie: 'spevnik' })} aria-current={data.keep ? 'page' : undefined}>Ako v spevníku</a>
		</span>
	{/if}
	{#if data.polozky?.some((x) => x.modlitba || x.telo || x.text)}
		<span class="seg" role="group" aria-label="Čo sa tlačí">
			<a href={link({ co: 'vsetko' })} aria-current={data.lenPiesne ? undefined : 'page'}>Všetko</a>
			<a href={link({ co: 'piesne' })} aria-current={data.lenPiesne ? 'page' : undefined}>Len piesne</a>
		</span>
	{/if}
	<button class="btn pri" onclick={() => print()}>Tlačiť alebo uložiť PDF</button>
</div>
{#snippet slova({ s, c }: (typeof sheets)[number])}
	<div class="pcols" class:two={c.parts.length > 1} style:--n={c.n}>
		{#each c.parts as part}
			<div class="col">
				{#if data.chords}
					<pre>{#each part.split('\n') as line, i}{#if isChordLine(line)}<b>{line}</b>{:else if isRoleLine(line, part.split('\n')[i - 1])}<strong class="role">{line}</strong>{:else}{line}{/if}{'\n'}{/each}</pre>
				{:else}
					{#each stanzas(part) as st}<p>{#each st as l, k}{#if k}<br />{/if}{#if isRoleLine(l, k ? 'x' : '')}<strong class="role">{l}</strong>{:else}{l}{/if}{/each}</p>{/each}
				{/if}
			</div>
		{/each}
	</div>
{/snippet}
<main class="paper" class:chords={data.chords} bind:this={paper}>
	<header class="cover">
		<h1>{book.name}</h1>
		<p class="sub">{[book.description, kind.toLowerCase()].filter(Boolean).join(', ')}</p>
		{#if riadky}
			<table class="porad"><tbody>
				{#each riadky as { x } (x.miesto)}<tr><th>{x.nazov}</th><td>{x.t}{#if x.druh !== 'piesen' && x.a}{' '}<small>{x.a}</small>{/if}</td><td class="k">{x.k ?? ''}</td></tr>{/each}
			</tbody></table>
		{:else}
			<ol class="toc">{#each printed as { s } (s.id)}<li>{s.title}</li>{/each}</ol>
		{/if}
	</header>
	{#if riadky}
		{#each riadky as { x, list } (x.miesto)}
			<section class="psong" class:riadok={!list && !slovne(x)}>
				<h2><span class="no">{x.nazov}</span> {x.t}{#if !list && x.a}{' '}<small>{x.druh === 'piesen' ? 'slová sú vyššie' : x.a}</small>{/if}</h2>
				{#if list}
					{@const pod = [byline(list.s), data.chords && x.k && `tónina ${x.k}`].filter(Boolean).join(' · ')}
					{#if pod}<p class="by">{pod}</p>{/if}
					{@render slova(list)}
				{:else if slovne(x)}<Slova {x} cele />{/if}
			</section>
		{/each}
	{:else}
		{#each printed as { s, c }, i (s.id)}
			<section class="psong">
				<h2><span class="no">{i + 1}.</span> {s.title}</h2>
				{#if byline(s)}<p class="by">{byline(s)}</p>{/if}
				{@render slova({ s, c })}
			</section>
		{/each}
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<!-- avoid-ai-design-ignore-file: SD5 — the grey number is the song number on paper, as in a printed songbook -->
