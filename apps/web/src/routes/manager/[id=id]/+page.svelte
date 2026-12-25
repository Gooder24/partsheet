<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import KdePatri from '#lib/components/KdePatri.svelte';
	import ProgramView from '#lib/components/ProgramView.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import { bookList, rememberList, unique } from '#lib/songList.ts';
	import { modeOf } from '#lib/modes.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	const book = $derived(data.book);
	const songs = $derived(unique(book.chapters.flatMap((c) => c.songs)));
	// a song opened from here walks the songbook in its order, and Späť comes back here
	$effect(() => rememberList(bookList(book, data.editable)));
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');
	const lyrics = modeOf('lyrics');
</script>

<svelte:head><title>{book.name}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" list />
<div class="shell">
	<SpevnikyNav kniha={{ meno: book.name, piesni: songs.length }} />
	<main class:prg-main={!!data.program}>
		{#if data.program}
			<ProgramView program={data.program} editable={data.editable} kam={data.kam} />
		{:else}
			<h2>{book.name}</h2>
			<p class="when">{[book.description, `${songs.length} ${n(songs.length)}`, book.owner && `spravuje ${book.owner}`].filter(Boolean).join(', ')}</p>
			<KdePatri kam={data.kam} />
			{#if songs.length || data.editable}
				<p class="print">
					{#if data.editable}<a class="btn sm" href="/manager/{book.id}/upravit">Upraviť spevník</a>{/if}
					{#if songs.length}<a class="btn sm" href="/manager/{book.id}/tlac?mod=lyrics">Texty na tlač</a> <a class="btn sm" href="/manager/{book.id}/tlac?mod=chords">Akordy na tlač</a>{/if}
					{#if songs.length}<a class="btn sm" href="/premietanie?spevnik={book.id}">Premietať{data.kam?.miesto ? `: ${data.kam.miesto.meno}` : ''}</a>{/if}
				</p>
			{/if}
			{#each book.chapters as c}
				{#if c.name && book.chapters.length > 1}<h3 class="sec">{c.name}</h3>{/if}
				<ul class="hits" style="--c:var(--{lyrics.color});--ct:var(--{lyrics.text})">
					{#each c.songs as song, i (`${i}-${song.id}`)}<SongRow {song} href="/lyrics/song/{song.id}?spevnik={book.id}" />{/each}
				</ul>
			{:else}
				<p class="empty">V spevníku zatiaľ nie je žiadna pieseň.</p>
			{/each}
		{/if}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
