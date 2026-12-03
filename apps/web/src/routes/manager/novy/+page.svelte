<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongbookEditor, { NEW_SONGBOOK } from '#lib/components/SongbookEditor.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Nový spevník, Partsheet</title></svelte:head>

<Header mode="manager" />
<main class="edit">
	<h2>Nový spevník</h2>
	<p class="when">Spevník bude tvoj: meniť ho môžeš ty a správca. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongbookEditor book={NEW_SONGBOOK} known={{}} error={form?.error} cancel="/manager" />
</main>
