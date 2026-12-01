<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongEditor, { NEW_SONG } from '#lib/components/SongEditor.svelte';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head><title>Nová pieseň, Dvorište</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Nová pieseň</h2>
	<p class="when">Pieseň bude hneď v Dvorišti, v kategórii {data.category}. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongEditor song={NEW_SONG} choices={data.choices} category={data.category} error={form?.error} cancel="/{params.mode}" />
</main>
