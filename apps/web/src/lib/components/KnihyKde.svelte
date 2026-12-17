<script lang="ts">
	// Songbooks of a community (ukaz="miesto": each says where it is sung) or of a place (ukaz="spolocenstvo": whose it is).
	// premietat: the plátno each can be sent to, right from the list
	import { PRENOSNY, type Kam } from '#lib/spolocenstva.ts';

	let { knihy, ukaz, prazdne, premietat = null }: { knihy: { id: number; name: string; kam: NonNullable<Kam> }[]; ukaz: 'miesto' | 'spolocenstvo'; prazdne: string; premietat?: string | null } = $props();
	let vsetky = $state(false);
	const vidno = $derived(vsetky ? knihy : knihy.slice(0, 12));
</script>

{#if knihy.length}
	<ul class="veci">
		{#each vidno as k (k.id)}
			<li><a href="/manager/{k.id}"><b>{k.name}</b><span>{ukaz === 'miesto' ? (k.kam.miesto?.meno ?? PRENOSNY) : k.kam.spolocenstvo.meno}</span></a>
				{#if premietat}<a class="btn sm" href="/premietanie/{premietat}?spevnik={k.id}" aria-label="Premietať: {k.name}">Premietať</a>{/if}</li>
		{/each}
	</ul>
	{#if knihy.length > vidno.length}<p class="add"><button class="btn sm" type="button" onclick={() => (vsetky = true)}>Ukázať všetkých {knihy.length}</button></p>{/if}
{:else}<p class="empty">{prazdne}</p>{/if}

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
