<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import Difficulty from '#lib/components/Difficulty.svelte';
	import Tag from '#lib/components/Tag.svelte';
	import { INSTRUMENTS, type InstrumentName } from '#lib/components/Icon.ts';
	import { rememberList } from '#lib/songList.ts';
	import { FIRST_ROWS, later, moreRows, NEXT_ROWS, rowsSeen } from '#lib/rows.ts';
	import { flushSync, tick, untrack } from 'svelte';
	import { beforeNavigate, snapshot } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { wide } from '#lib/wide.ts';
	import { modeOf } from '#lib/modes.ts';
	import { tempoById } from '#lib/notes/tempo.ts';
	import type { Filter } from '#lib/server/songs.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';
	import { ORD, SKUPINY } from '#lib/program/typy.ts';

	let { data, params }: PageProps = $props();
	// a song opened from here walks this list with Predošlá, Ďalšia and swipe, and Späť comes back to it
	// (written once the browser is idle, or when leaving if it was not yet: the rows of a new search come first)
	let unwritten: (() => void) | null = null;
	const write = () => { unwritten?.(); unwritten = null; };
	$effect(() => {
		const { q, search, songs } = data;
		unwritten = () => rememberList({ q, search, songs: songs.map(({ id, title, artist }) => ({ id, title, artist })) });
		return later(write);
	});
	// the lists at the side only get other addresses with a new search, so they follow a frame after its songs
	let side = $state.raw(untrack(() => data));
	$effect(() => {
		const next = data;
		if (untrack(() => side) === next) return;
		const id = requestAnimationFrame(() => setTimeout(() => { if (next === data) side = next; }));
		return () => cancelAnimationFrame(id);
	});
	// a click before that frame still goes to the new search
	const catchUp = () => { if (side !== data) flushSync(() => { side = data; }); };
	// the first screen of songs comes from the server; the rest is added a few at a time while the page has nothing else to do,
	// so a slow phone draws, scrolls and types at once
	const at = () => `${params.mode}${data.search}`;
	let of = untrack(at);
	let shown = $state(FIRST_ROWS);
	$effect.pre(() => {
		if (at() !== of) [of, shown] = [at(), NEXT_ROWS];
	});
	$effect(() => (shown < data.songs.length && !navigating.type ? moreRows((n) => ((shown += n), tick())) : undefined));
	// Späť and a reload come back to the same place in the list: the rows down to it are there at once
	let rows = $state<HTMLElement>();
	snapshot({
		id: 'kniznica', // without it a reload onto a new build would not find the place
		capture: () => ({ rows: rowsSeen(rows), y: scrollY }),
		restore: (was) => {
			shown = Math.max(shown, was.rows);
			tick().then(() => scrollTo(0, was.y));
		}
	});
	// while another list is on its way, the rows under the screen go a few at a time: all of them at once held the page
	beforeNavigate((to) => {
		write();
		if (to.to?.route.id !== to.from?.route.id) return;
		const seen = rowsSeen(rows);
		const fewer = () => {
			if (!navigating.type || shown <= seen) return;
			shown = Math.max(seen, shown - 24);
			setTimeout(fewer);
		};
		setTimeout(fewer);
	});
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');

	// one value per filter; choosing the chosen one again takes it off
	const PARAM = { druh: 'druh', category: 'kategoria', tag: 'tag', difficulty: 'obtiaznost', instrument: 'nastroj', tempo: 'tempo' } as const;
	const WORD = { easy: 'ľahká', normal: 'stredná', hard: 'ťažká' } as const;
	// a value as it stands in an address, worked out once: a new search writes about 150 addresses again
	const inAddress = new Map<string, string>();
	const part = (name: string, value: string) => {
		const k = `${name}=${value}`;
		return inAddress.get(k) ?? (inAddress.set(k, `${new URLSearchParams({ [name]: value })}`), inAddress.get(k)!);
	};
	function link(from: typeof data, key: keyof Filter, value: string) {
		const p = from.q ? [part('q', from.q)] : [];
		for (const k of Object.keys(PARAM) as (keyof Filter)[]) {
			const v = k === key ? (from.filter[k] === value ? '' : value) : from.filter[k];
			if (v) p.push(part(PARAM[k], v));
		}
		return `/${params.mode}${p.length ? `?${p.join('&')}` : ''}`;
	}
	// a tag on a song row shows only the songs with that tag
	const tagOnly = (tag: string) => `/${params.mode}?${part(PARAM.tag, tag)}`;
	const DRUHY = [['piesne', 'Piesne'], ['liturgicke', 'Liturgické']] as const;
	// the marks offered beside the list, or above it on a phone: the parts of the Mass for the liturgical ones, the rest for the songs
	const LITURGICKE = SKUPINY[0].name;
	const skupiny = (d: typeof data) => d.facets.tags.filter((g) => !d.druh || (g.name === LITURGICKE) === (d.druh === 'liturgicke'));
	/** More themes than this wait behind „ďalšie“. */
	const VIDNO = 14;
	// the other list has its own marks, so a chosen one stays behind
	const naDruh = (d: string) => `/${params.mode}?${[...(data.q ? [part('q', data.q)] : []), part(PARAM.druh, d)].join('&')}`;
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

<svelte:head><title>{data.q ? `„${data.q}“` : 'Knižnica'}, {SITE.nazov}</title></svelte:head>

{#snippet pick(t: { name: string; color: string | null; n: number })}
	<a class="pick" href={link(side, 'tag', t.name)} aria-current={side.filter.tag === t.name || undefined}><Tag name={t.name} color={t.color} /><span class="c">{t.n}</span></a>
{/snippet}
{#snippet znacky()}
	{#each skupiny(side) as g (g.name)}
		{@const naraz = SITE.duchovne ? VIDNO : g.tags.length}
		<section class="facet">
			<h3>{g.name === LITURGICKE ? 'Časť omše' : g.name}</h3>
			<p class="tgs">{#each g.tags.slice(0, naraz) as t}{@render pick(t)}{/each}</p>
			{#if g.tags.length > naraz}
				<details open={g.tags.slice(naraz).some((t) => t.name === side.filter.tag)}><summary>ďalšie ({g.tags.length - naraz})</summary><p class="tgs">{#each g.tags.slice(naraz) as t}{@render pick(t)}{/each}</p></details>
			{/if}
		</section>
	{/each}
{/snippet}

<Header mode={params.mode} q={data.q} list />
<div class="shell">
	{#if wide.current}<aside class="lists" onclickcapture={catchUp}>
		<h2>Knižnica</h2>
		<p class="when">hľadá sa v názvoch, interpretoch aj v textoch, bez ohľadu na diakritiku</p>
		{#if side.categories.length > 1}<ul class="list flat cats">
			{#each side.categories as c}
				<li aria-current={side.filter.category === c.name || undefined}>
					<a href={link(side, 'category', c.name)}><span class="t">{c.name}</span></a><span class="c">{c.n}</span>
				</li>
			{/each}
		</ul>{/if}
		{#if SITE.duchovne}{@render znacky()}{/if}
		<section class="facet">
			<h3>Obtiažnosť</h3>
			<ul class="list flat">
				{#each side.facets.difficulties as d}
					<li aria-current={side.filter.difficulty === d.name || undefined}>
						<a href={link(side, 'difficulty', d.name)}><Difficulty level={d.name} label /></a><span class="c">{d.n}</span>
					</li>
				{/each}
			</ul>
		</section>
		{#if side.facets.tempos.length}
			<section class="facet">
				<h3>Tempo</h3>
				<ul class="list flat">
					{#each side.facets.tempos as t}
						<li aria-current={side.filter.tempo === t.name || undefined}>
							<a href={link(side, 'tempo', t.name)} title="{t.range} úderov za minútu">{t.label}, {t.range}</a><span class="c">{t.n}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<section class="facet">
			<h3>Nástroje</h3>
			<ul class="list flat">
				{#each side.facets.instruments as i}
					{@const x = instrument(i.name)}
					{@const Icon = x?.[1]}
					<li aria-current={side.filter.instrument === i.name || undefined}>
						<a href={link(side, 'instrument', i.name)}>{#if Icon}<Icon width="17" height="17" aria-hidden="true" />{/if}{x?.[0] ?? i.name}</a><span class="c">{i.n}</span>
					</li>
				{/each}
			</ul>
		</section>
		{#if !SITE.duchovne}{@render znacky()}{/if}
	</aside>{/if}
	<main>
		{#if data.pocty}
			<nav class="druhy" aria-label="Druh piesní">
				{#each DRUHY as [d, nazov]}<a href={naDruh(d)} aria-current={data.druh === d ? 'page' : undefined}>{nazov} <span class="num">{data.pocty[d]}</span></a>{/each}
			</nav>
			{#if !wide.current}
				<div class="kedy" onclickcapture={catchUp} role="presentation">{#each skupiny(side).slice(0, 1) as g}{#each g.tags as t}{@render pick(t)}{/each}{/each}</div>
			{/if}
		{/if}
		<h2>{data.q ? `Slovo „${data.q}“` : chosen.length ? 'Vybrané piesne' : data.druh === 'liturgicke' ? 'Liturgické podľa poradia v omši' : 'Najčastejšie otvárané'}</h2>
		<p class="when">{data.total} {n(data.total)}{data.druh === 'liturgicke' ? '' : data.q || chosen.length ? ', najčastejšie otvárané hore' : ' v knižnici'}</p>
		{#if page.data.user}<p class="add"><a class="btn sm" href="/{params.mode}/nova">Nová pieseň</a> <a class="btn sm" href="/{params.mode}/import">Importovať</a></p>
		{:else if SITE.ucty}<p class="add"><a class="btn sm" href="/prihlasenie/novy?spat=/{params.mode}/import">Pridať pieseň</a></p>{/if}
		{#if chosen.length}
			<p class="chosen">{#each chosen as c}<a class="btn sm" href={link(data, c.key, c.value)} title="Zrušiť filter">{c.label} ×</a>{/each}</p>
		{/if}
		<ul class="hits" bind:this={rows} style="--c:var(--{modeOf(params.mode).color});--ct:var(--{modeOf(params.mode).text})">
			{#each data.songs.slice(0, shown) as song, i (song.id)}
				{#if song.ord && song.ord !== data.songs[i - 1]?.ord}<li class="cast"><h3>{ORD[song.ord]}</h3></li>{/if}
				<!-- under its heading a liturgical song does not say the part again -->
				<SongRow song={song.ord ? { ...song, tags: song.tags.slice(1) } : song} href="/{params.mode}/song/{song.id}" tagHref={tagOnly} />
			{/each}
		</ul>
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
