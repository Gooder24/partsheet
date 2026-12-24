<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SongEditor from '#lib/components/SongEditor.svelte';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head><title>Upraviť {data.song.title}, Partsheet</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Upraviť pieseň</h2>
	<p class="when">Uložená zmena je hneď v Partsheete. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongEditor song={data.song} choices={data.choices} category={data.category} sources={data.sources} error={form?.error} cancel="/{params.mode}/song/{data.id}" deletable={data.deletable} />
</main>
