<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import ProgramEditor from '#lib/components/ProgramEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Nová omša alebo chvály, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<ProgramEditor dnes={data.dnes} dni={data.dni} minule={data.minule} piesne={data.piesne} moje={data.moje} preklady={data.preklady} citania={data.citania} error={form?.error} cancel="/manager" kde={data.kde} />
