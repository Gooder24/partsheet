<script lang="ts">
	import '#lib/ds/inde.css';
	import { untrack } from 'svelte';
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import Header from '#lib/components/Header.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import { hiddenHere, LIST_PARTS, saveHide, type ListPart } from '#lib/listParts.ts';
	import { FIRST, modeOf, isSongMode, type Mode } from '#lib/modes.ts';
	import { forgetList } from '#lib/songList.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	const mode = $derived(data.mode as Mode);
	const songMode = $derived(isSongMode(mode) ? mode : FIRST);
	// what this browser hides; the cookie keeps it, so the server already rendered these chips right (the phone, which makes
	// this page without a signal, does not know it)
	let hidden = $state<ListPart[]>(untrack(() => (browser ? hiddenHere() : [...data.hide])));
	function toggle(part: ListPart) {
		hidden = hidden.includes(part) ? hidden.filter((p) => p !== part) : [...hidden, part];
		saveHide(hidden);
	}
</script>

<svelte:head><title>Nastavenia, {SITE.nazov}</title></svelte:head>

<Header {mode} />
<main class="settings">
	<h2>Nastavenia</h2>
	<section class="card">
		<h3>Účet</h3>
		{#if page.data.user}
			<p class="sub">Prihlásený ako {page.data.user.name}. Môžeš pridávať piesne a upravovať tie svoje, správca všetky.</p>
			<form method="POST" action="/odhlasenie" onsubmit={forgetList}><button class="btn">Odhlásiť</button></form>
		{:else}
			<p class="sub">Prihlás sa a môžeš pridávať a upravovať piesne. Meno a heslo zo spevnik.mustangy.sk platia aj tu.</p>
			<a class="btn pri" href="/prihlasenie?spat=/nastavenia">Prihlásiť</a>
			{#if SITE.ucty}<a class="btn" href="/prihlasenie/novy">Založiť účet</a>{/if}
		{/if}
	</section>
	<section class="card">
		<h3>Zoznam piesní</h3>
		<p class="sub">Ťukni, čo chceš pri piesňach vidieť. Názov je vždy. Uložené len v tomto zariadení.</p>
		{#if data.preview}
			<!-- only an example: inert, so a tap does not leave Nastavenia -->
			<ul class="hits preview" inert style="--c:var(--{modeOf(songMode).color});--ct:var(--{modeOf(songMode).text})">
				<SongRow song={data.preview} href="/{songMode}/song/{data.preview.id}" tagHref={(t) => `/${songMode}?tag=${encodeURIComponent(t)}`} />
			</ul>
		{/if}
		<div class="chips">
			{#each LIST_PARTS as [part, label]}
				<button type="button" class="chip" aria-pressed={!hidden.includes(part)} onclick={() => toggle(part)}>{label}</button>
			{/each}
		</div>
	</section>
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
