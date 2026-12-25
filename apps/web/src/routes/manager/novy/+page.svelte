<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SongbookEditor, { NEW_SONGBOOK } from '#lib/components/SongbookEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Nový spevník, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<main class="edit">
	<h2>Nový spevník</h2>
	<p class="when">Meniť ho bude môcť celé spoločenstvo. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongbookEditor book={NEW_SONGBOOK} known={{}} error={form?.error} cancel="/manager" kde={data.kde} />
</main>
