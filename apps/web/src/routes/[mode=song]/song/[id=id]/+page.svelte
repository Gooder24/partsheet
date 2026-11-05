<script lang="ts">
	import { isChordLine } from '@partsheet/engine';
	import Header from '#lib/components/Header.svelte';
	import Difficulty from '#lib/components/Difficulty.svelte';
	import Tag from '#lib/components/Tag.svelte';
	import type { PageProps } from './$types';

	// E0 shows the song plainly so the mode switch can be tried on it; the real Akordy page is E1, Texty E2
	let { data, params }: PageProps = $props();
	const s = $derived(data.song);
	const stanzas = $derived(s.lyrics.split(/\n{2,}/));
</script>

<svelte:head><title>{s.title}, Partsheet</title></svelte:head>

<Header mode={params.mode} />
<div class="shell">
	<aside>
		<a class="btn sm" href="/{params.mode}">Späť do knižnice</a>
	</aside>
	<main>
		<article class="sheet song-page">
			<span class="holes"></span>
			<h1>{s.title}</h1>
			<p class="by">{s.artist ?? 'bez interpreta'}{s.category ? `, ${s.category}` : ''}</p>
			<div class="meta">
				<Difficulty level={s.difficulty} label />
				{#if s.nsfw}<span class="nsfw">18+</span>{/if}
				{#if s.needsReview}<span class="mk">na kontrolu</span>{/if}
				{#if params.mode === 'chords' && s.capo}<span>capo {s.capo}</span>{/if}
				<span class="tgs">{#each s.tags as t}<Tag name={t.name} color={t.color} />{/each}</span>
			</div>
			{#if params.mode === 'chords'}
				<pre>{#each s.content.split('\n') as line}{#if isChordLine(line)}<b>{line}</b>{:else}{line}{/if}{'\n'}{/each}</pre>
			{:else if params.mode === 'lyrics'}
				<div class="lyr">{#each stanzas as st}<p>{#each st.split('\n') as l, i}{#if i}<br />{/if}{l}{/each}</p>{/each}</div>
			{:else}
				<p class="when">Noty k tejto piesni zatiaľ nie sú. Pribudnú v E4, dovtedy prepni na Akordy klávesom 2.</p>
			{/if}
		</article>
	</main>
</div>
