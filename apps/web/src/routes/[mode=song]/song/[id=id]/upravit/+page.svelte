<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongEditor from '#lib/components/SongEditor.svelte';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head><title>Upraviť {data.song.title}, Dvorište</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Upraviť pieseň</h2>
	<p class="when">Uložená zmena je hneď v Dvorišti. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongEditor song={data.song} choices={data.choices} category={data.category} error={form?.error} cancel="/{params.mode}/song/{data.id}" />
</main>
