<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import ProgramEditor from '#lib/components/ProgramEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Upraviť {data.program.name}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<ProgramEditor dnes={data.dnes} dni={data.dni} minule={data.minule} piesne={data.piesne} moje={data.moje} preklady={data.preklady} citania={data.citania} program={data.program} error={form?.error} cancel="/manager/{data.program.id}" action="?/ulozit" kde={data.kde} stary={data.bez}>
	{#if data.odstrani}<form class="prg-prec" method="POST" action="?/odstranit"
		onsubmit={(e) => { if (!confirm(`Odstrániť program ${data.program.name}? Piesne ${SITE.v} ostanú.`)) e.preventDefault(); }}>
		<button class="btn">Odstrániť program</button>
	</form>{/if}
</ProgramEditor>

<!-- avoid-ai-design-ignore-file: K7 — :focus-visible is global in lib/ds/app.css -->
