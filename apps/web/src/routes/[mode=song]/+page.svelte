<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import SongRow from '#lib/components/SongRow.svelte';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');
</script>

<svelte:head><title>{data.q ? `„${data.q}“` : 'Knižnica'}, Partsheet</title></svelte:head>

<Header mode={params.mode} q={data.q} />
<div class="shell">
	<aside class="lists">
		<h2>Knižnica</h2>
		<p class="when">hľadá sa v názvoch, interpretoch aj v textoch, bez ohľadu na diakritiku</p>
		<ul class="list flat">
			{#each data.categories as c}<li><span class="t">{c.name}</span><span class="c">{c.n}</span></li>{/each}
		</ul>
		<p class="note">Filtre* podľa kategórie, obtiažnosti a nástroja pribudnú v E1.</p>
	</aside>
	<main>
		<h2>{data.q ? `Slovo „${data.q}“` : 'Najčastejšie otvárané'}</h2>
		<p class="when">{data.total} {n(data.total)}{data.q ? ', najčastejšie otvárané hore' : ' v knižnici'}{data.songs.length < data.total ? `, ukázaných ${data.songs.length}` : ''}</p>
		<ul class="hits">
			{#each data.songs as song (song.id)}<SongRow {song} href="/{params.mode}/song/{song.id}" />{/each}
		</ul>
	</main>
</div>
