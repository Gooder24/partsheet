<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SongbookEditor from '#lib/components/SongbookEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Upraviť {data.book.name}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<main class="edit">
	<h2>Upraviť spevník</h2>
	<p class="when">Uložená zmena je hneď na webe. Na spevnik.mustangy.sk sa neprenesie.</p>
	<SongbookEditor book={data.book} known={data.known} error={form?.error} cancel="/manager/{data.id}" action="?/ulozit" hidden={data.hidden} kde={data.kde} bez={data.bez} />
	{#if data.odstrani}<form class="remove" method="POST" action="?/odstranit"
		onsubmit={(e) => { if (!confirm(`Odstrániť spevník ${data.book.name}? Piesne v Partsheete ostanú.`)) e.preventDefault(); }}>
		<button class="btn">Odstrániť spevník</button>
	</form>{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
