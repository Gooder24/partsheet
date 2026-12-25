<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SongEditor, { NEW_SONG } from '#lib/components/SongEditor.svelte';
	import { ytOdkaz } from '#lib/zoznam.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form, params }: PageProps = $props();
	const z = $derived(data.zoznam);
	// a song from the catalogue waits for its check like an imported one
	const song = $derived(z ? { ...NEW_SONG, title: z.title, artist: z.artist || null, youtube: z.yt && ytOdkaz(z.yt), visibility: 'review' as const } : NEW_SONG);
</script>

<svelte:head><title>Nová pieseň, {SITE.nazov}</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Nová pieseň</h2>
	<p class="when">Pieseň bude hneď na webe vo vybranej kategórii. Na spevnik.mustangy.sk sa neprenesie.</p>
	{#if z?.piesen}<p class="when">V spevníku už je: <a class="lnk" href="/{params.mode}/song/{z.piesen}">otvoriť pieseň</a>.</p>
	{:else if z?.skryta}<p class="when">Túto pieseň už niekto do spevníka pridal ako súkromnú a pripravuje ju. Nemusíš ju pridávať znova.</p>{/if}
	<SongEditor {song} choices={data.choices} category={data.category} error={form?.error} cancel="/{params.mode}" />
</main>
