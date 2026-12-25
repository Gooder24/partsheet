<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Kontrola s videom, {SITE.nazov}</title></svelte:head>

<Header mode="chords" />
<main class="edit">
	<h2>Kontrola s videom</h2>
	{#if data.next}
		<p>Texty, ktorými si import nebol istý, sú skontrolované. Ostatné piesne „bez kontroly“ s videom: {data.rest}.</p>
		<p class="add"><a class="btn pri" href="/chords/song/{data.next}/kontrola">Kontrolovať aj tie</a></p>
	{:else}
		<p>Nič nečaká na kontrolu. Pieseň sem príde, keď je „bez kontroly“ a má video na YouTube.</p>
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
