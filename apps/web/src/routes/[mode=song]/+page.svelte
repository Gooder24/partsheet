<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import Difficulty from '#lib/components/Difficulty.svelte';
	import Tag from '#lib/components/Tag.svelte';
	import { INSTRUMENTS, type InstrumentName } from '#lib/components/Icon.ts';
	import { rememberList } from '#lib/songList.ts';
	import { beginRows, leaveRows, moreRows, nextRows, rowsOnReturn } from '#lib/rows.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { wide } from '#lib/wide.ts';
	import { modeOf } from '#lib/modes.ts';
	import { tempoById } from '#lib/notes/tempo.ts';
	import type { Filter } from '#lib/server/songs.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
	// a song opened from here walks this list with Predošlá, Ďalšia and swipe, and Späť comes back to it
	$effect(() => rememberList({ q: data.q, search: data.search, songs: data.songs.map(({ id, title, artist }) => ({ id, title, artist })) }));
	// the first screen of songs comes from the server; the rest is added a few at a time while the page has nothing else to do,
	// so a slow phone draws, scrolls and types at once
	const at = () => `${params.mode}${data.search}`;
	let of = untrack(at);
	let shown = $state(untrack(() => beginRows(of)));
	$effect.pre(() => {
		if (at() !== of) [of, shown] = [at(), nextRows(at(), back)];
	});
	$effect(() => (shown < data.songs.length && !going ? moreRows((n) => ((shown += n), tick())) : undefined));
	// Späť comes back to the same place in the list: the rows down to it are there at once
	let rows = $state<HTMLElement>();
	const leave = () => leaveRows(of, rows);
	let back = false;
	// while another list is on its way, the rows under the screen go a few at a time: all of them at once held the page
	let going = $state(false);
	beforeNavigate((to) => {
		const seen = leave();
		back = to.type === 'popstate';
		if (to.to?.route.id !== to.from?.route.id) return;
		going = true;
		const fewer = () => {
			if (!going || shown <= seen) return;
			shown = Math.max(seen, shown - 24);
			setTimeout(fewer);
		};
		setTimeout(fewer);
		to.complete.catch(() => {}).then(() => (going = false));
	});
	onMount(() => {
		const was = rowsOnReturn(of);
		if (!was) return;
		shown = Math.max(shown, was.rows);
		tick().then(() => scrollTo(0, was.y));
	});
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');

	// one value per filter; choosing the chosen one again takes it off
	const PARAM = { category: 'kategoria', tag: 'tag', difficulty: 'obtiaznost', instrument: 'nastroj', tempo: 'tempo' } as const;
	const WORD = { easy: 'ľahká', normal: 'stredná', hard: 'ťažká' } as const;
	function link(key: keyof Filter, value: string) {
		const p = new URLSearchParams();
		if (data.q) p.set('q', data.q);
		for (const k of Object.keys(PARAM) as (keyof Filter)[]) {
			const v = k === key ? (data.filter[k] === value ? '' : value) : data.filter[k];
			if (v) p.set(PARAM[k], v);
		}
		return `/${params.mode}${p.size ? `?${p}` : ''}`;
	}
	// a tag on a song row shows only the songs with that tag
	const tagOnly = (tag: string) => `/${params.mode}?${new URLSearchParams({ [PARAM.tag]: tag })}`;
	const instrument = (name: string) => INSTRUMENTS[name as InstrumentName];
	const chosen = $derived(
		[
			data.filter.category && { key: 'category' as const, value: data.filter.category, label: data.filter.category },
			data.filter.tag && { key: 'tag' as const, value: data.filter.tag, label: data.filter.tag },
			data.filter.difficulty && { key: 'difficulty' as const, value: data.filter.difficulty, label: WORD[data.filter.difficulty as keyof typeof WORD] ?? data.filter.difficulty },
			data.filter.instrument && { key: 'instrument' as const, value: data.filter.instrument, label: instrument(data.filter.instrument)?.[0] ?? data.filter.instrument },
			data.filter.tempo && { key: 'tempo' as const, value: data.filter.tempo, label: `tempo ${tempoById(data.filter.tempo)?.label ?? data.filter.tempo}` }
		].filter((x) => !!x)
	);
</script>

<svelte:window onpagehide={leave} />
<svelte:head><title>{data.q ? `„${data.q}“` : 'Knižnica'}, Partsheet</title></svelte:head>

<Header mode={params.mode} q={data.q} list />
<div class="shell">
	{#if wide.current}<aside class="lists">
		<h2>Knižnica</h2>
		<p class="when">hľadá sa v názvoch, interpretoch aj v textoch, bez ohľadu na diakritiku</p>
		<ul class="list flat cats">
			{#each data.categories as c}
				<li aria-current={data.filter.category === c.name || undefined}>
					<a href={link('category', c.name)}><span class="t">{c.name}</span></a><span class="c">{c.n}</span>
				</li>
			{/each}
		</ul>
		<section class="facet">
			<h3>Obtiažnosť</h3>
			<ul class="list flat">
				{#each data.facets.difficulties as d}
					<li aria-current={data.filter.difficulty === d.name || undefined}>
						<a href={link('difficulty', d.name)}><Difficulty level={d.name} label /></a><span class="c">{d.n}</span>
					</li>
				{/each}
			</ul>
		</section>
		{#if data.facets.tempos.length}
			<section class="facet">
				<h3>Tempo</h3>
				<ul class="list flat">
					{#each data.facets.tempos as t}
						<li aria-current={data.filter.tempo === t.name || undefined}>
							<a href={link('tempo', t.name)} title="{t.range} úderov za minútu">{t.label}, {t.range}</a><span class="c">{t.n}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<section class="facet">
			<h3>Nástroje</h3>
			<ul class="list flat">
				{#each data.facets.instruments as i}
					{@const x = instrument(i.name)}
					{@const Icon = x?.[1]}
					<li aria-current={data.filter.instrument === i.name || undefined}>
						<a href={link('instrument', i.name)}>{#if Icon}<Icon width="17" height="17" aria-hidden="true" />{/if}{x?.[0] ?? i.name}</a><span class="c">{i.n}</span>
					</li>
				{/each}
			</ul>
		</section>
		{#each data.facets.tags as g}
			<section class="facet">
				<h3>{g.name}</h3>
				<p class="tgs">
					{#each g.tags as t}
						<a class="pick" href={link('tag', t.name)} aria-current={data.filter.tag === t.name || undefined}><Tag name={t.name} color={t.color} /><span class="c">{t.n}</span></a>
					{/each}
				</p>
			</section>
		{/each}
	</aside>{/if}
	<main>
		<h2>{data.q ? `Slovo „${data.q}“` : chosen.length ? 'Vybrané piesne' : 'Najčastejšie otvárané'}</h2>
		<p class="when">{data.total} {n(data.total)}{data.q || chosen.length ? ', najčastejšie otvárané hore' : ' v knižnici'}</p>
		{#if page.data.user}<p class="add"><a class="btn sm" href="/{params.mode}/nova">Nová pieseň</a> <a class="btn sm" href="/{params.mode}/import">Importovať</a></p>{/if}
		{#if chosen.length}
			<p class="chosen">{#each chosen as c}<a class="btn sm" href={link(c.key, c.value)} title="Zrušiť filter">{c.label} ×</a>{/each}</p>
		{/if}
		<ul class="hits" bind:this={rows} style="--c:var(--{modeOf(params.mode).color});--ct:var(--{modeOf(params.mode).text})">
			{#each data.songs.slice(0, shown) as song (song.id)}<SongRow {song} href="/{params.mode}/song/{song.id}" tagHref={tagOnly} />{/each}
		</ul>
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
