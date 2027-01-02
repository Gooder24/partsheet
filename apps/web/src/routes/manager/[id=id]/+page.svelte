<script lang="ts">
	import { piesni } from '#lib/slovom.ts';
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import KdePatri from '#lib/components/KdePatri.svelte';
	import ProgramView from '#lib/components/ProgramView.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import { bookList, rememberList, unique } from '#lib/songList.ts';
	import { FIRST_ROWS, moreRows, PHONE_ROWS, rowsSeen } from '#lib/rows.ts';
	import { tick, untrack } from 'svelte';
	import { snapshot } from '$app/navigation';
	import { navigating } from '$app/state';
	import { modeOf } from '#lib/modes.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	const book = $derived(data.book);
	const songs = $derived(unique(book.chapters.flatMap((c) => c.songs)));
	// a song opened from here walks the songbook in its order, and Späť comes back here
	$effect(() => rememberList(bookList(book, data.editable)));
	const lyrics = modeOf('lyrics');
	// a songbook can have hundreds of songs, and all of them at once held a phone for a second: the screen first, the rest a few
	// at a time, as in the library. `before` is how many songs come before each chapter.
	const before = $derived(book.chapters.map((_, i) => book.chapters.slice(0, i).reduce((n, c) => n + c.songs.length, 0)));
	const all = $derived(book.chapters.reduce((n, c) => n + c.songs.length, 0));
	const first = () => (navigating.type ? PHONE_ROWS : FIRST_ROWS);
	let of = untrack(() => book.id);
	let shown = $state(untrack(first));
	$effect.pre(() => {
		if (book.id !== of) [of, shown] = [book.id, untrack(first)];
	});
	$effect(() => (!data.program && shown < all && !navigating.type ? moreRows((n) => ((shown += n), tick())) : undefined));
	// Späť in the browser comes back to the same place: the rows down to it are there at once
	let main = $state<HTMLElement>();
	snapshot({
		id: 'spevnik',
		capture: () => ({ rows: rowsSeen(main?.querySelectorAll('.hits > *')), y: scrollY }),
		restore: (was) => {
			shown = Math.max(shown, was.rows);
			tick().then(() => scrollTo(0, was.y));
		}
	});
</script>

<svelte:head><title>{book.name}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" list />
<div class="shell">
	<SpevnikyNav kniha={{ meno: book.name, piesni: songs.length }} />
	<main class:prg-main={!!data.program} bind:this={main}>
		{#if data.program}
			<ProgramView program={data.program} editable={data.editable} kam={data.kam} />
		{:else}
			<h2>{book.name}</h2>
			<p class="when">{[book.description, piesni(songs.length), book.owner && `spravuje ${book.owner}`].filter(Boolean).join(', ')}</p>
			<KdePatri kam={data.kam} />
			{#if songs.length || data.editable}
				<p class="print">
					{#if data.editable}<a class="btn sm" href="/manager/{book.id}/upravit">Upraviť spevník</a>{/if}
					{#if songs.length}<a class="btn sm" href="/manager/{book.id}/tlac?mod=lyrics">Texty na tlač</a> <a class="btn sm" href="/manager/{book.id}/tlac?mod=chords">Akordy na tlač</a>{/if}
					{#if songs.length}<a class="btn sm" href="/premietanie?spevnik={book.id}">Premietať{data.kam?.miesto ? `: ${data.kam.miesto.meno}` : ''}</a>{/if}
				</p>
			{/if}
			{#each book.chapters as c, k}
				{#if before[k] < shown}
				{#if c.name && book.chapters.length > 1}<h3 class="sec">{c.name}</h3>{/if}
				<ul class="hits" style="--c:var(--{lyrics.color});--ct:var(--{lyrics.text})">
					{#each c.songs.slice(0, shown - before[k]) as song, i (`${i}-${song.id}`)}<SongRow {song} href="/lyrics/song/{song.id}?spevnik={book.id}" />{/each}
				</ul>
				{/if}
			{:else}
				<p class="empty">V spevníku zatiaľ nie je žiadna pieseň.</p>
			{/each}
		{/if}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
