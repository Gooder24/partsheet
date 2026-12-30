<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import NotesEditor from '#lib/components/NotesEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head><title>Noty {data.title}, {SITE.nazov}</title></svelte:head>

<Header mode={params.mode} />
<main class="edit">
	<h2>Noty: {data.title}</h2>
	<!-- the page differs with the song's visibility, so a copy from when it was public is never reused (service-worker/index.ts) -->
	<p class="when">{data.public
		? 'Uložené noty uvidí každý v režime Noty, každý vo svojom ladení nástroja.'
		: 'Pieseň je súkromná: noty uvidí len ten, kto ju pridal, a správca.'}</p>
	{#key form?.abc}
		<NotesEditor id={data.id} title={data.title} video={data.video} abc={form?.abc ?? data.notes?.abc ?? null} saved={!!data.notes} error={form?.error} />
	{/key}
</main>
