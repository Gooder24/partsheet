<script lang="ts">
	import { DESIATKY, VSETKY_MODLITBY } from '#lib/program/ruzenec.ts';
	import { teloTextu, type Telo } from '#lib/program/telo.ts';
	import type { Polozka } from '#lib/program/typy.ts';

	// the whole words of a line that is not a song: a prayer, a reading, someone's own text. What belongs to the Mass and
	// the readings are long, so they open on a click; `cele` (print) has everything open.
	let { x, cele = false }: { x: Pick<Polozka, 'modlitba' | 'odkaz' | 'text' | 'telo'>; cele?: boolean } = $props();
	const m = $derived(x.modlitba ? VSETKY_MODLITBY[x.modlitba] : undefined);
	const otvorene = $derived(cele || (!!m && !m.omsa && !DESIATKY[x.modlitba!]));
	// the editor knows only where a reading is: its words are asked for when someone opens them
	let prislo = $state.raw<{ odkaz: string; telo: Telo | null } | null>(null);
	const telo = $derived(x.telo ?? (m ? teloTextu(m.text) : x.text !== undefined ? teloTextu(x.text) : prislo?.odkaz === x.odkaz ? prislo?.telo : undefined));
	let ukazat = $state(false);
	$effect(() => {
		const odkaz = x.odkaz;
		if (!ukazat || telo !== undefined || !odkaz) return;
		void fetch(`/biblia.json?odkaz=${encodeURIComponent(odkaz)}`).then((r) => (r.ok ? r.json() : null), () => null).then((s: { telo: Telo } | null) => (prislo = { odkaz, telo: s?.telo ?? null }));
	});
</script>

{#snippet slova(t: Telo)}
	<div class="modl">
		{#each t.odseky as o}
			{#if o.nadpis}<p class="podn">{o.nadpis}</p>{/if}
			<p>{#each o.r as r, i}{#if i}{#if o.proza}{' '}{:else}<br />{/if}{/if}{#if r.v}<sup>{r.v}</sup>{/if}{#if r.kto && o.r[i - 1]?.kto !== r.kto}<span class="kto">{r.kto === 'l' ? 'R.:' : 'K.:'}</span>{' '}{/if}{#if r.kto === 'l'}<b>{r.t}</b>{:else}{r.t}{/if}{/each}</p>
		{/each}
	</div>
{/snippet}

{#if otvorene}{#if telo}{@render slova(telo)}{/if}
{:else if telo?.odseky.length !== 0}
	<details class="slova-t" bind:open={ukazat}>
		<summary>{ukazat ? 'Skryť text' : 'Ukázať text'}</summary>
		{#if telo}{@render slova(telo)}{:else}<p class="modl" role="status">{telo === null ? 'Text sa nenačítal, skús to o chvíľu.' : 'Načítavam text…'}</p>{/if}
	</details>
{/if}
