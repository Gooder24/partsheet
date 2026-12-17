<script lang="ts">
	import { MODLITBY } from '#lib/program/modlitby.ts';

	// the whole text of a prayer, with its lines kept
	let { id }: { id: string } = $props();
</script>

<div class="modl">
	{#each MODLITBY[id]?.text.split('\n\n') ?? [] as odsek}
		<p>{#each odsek.split('\n') as r, i}{#if i}<br />{/if}{r}{/each}</p>
	{/each}
</div>
