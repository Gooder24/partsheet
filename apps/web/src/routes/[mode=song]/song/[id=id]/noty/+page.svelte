<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import NotesEditor from '#lib/components/NotesEditor.svelte';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head><title>Noty {data.title}, Partsheet</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Noty: {data.title}</h2>
	<p class="when">Uložené noty uvidí každý v režime Noty, každý vo svojom ladení nástroja.</p>
	{#key form?.abc}
		<NotesEditor id={data.id} title={data.title} youtube={data.youtube} abc={form?.abc ?? data.notes?.abc ?? null} saved={!!data.notes} savedAt={data.notes?.at ?? null} source={form?.source} fromRecording={data.fromRecording} error={form?.error} />
	{/key}
</main>
