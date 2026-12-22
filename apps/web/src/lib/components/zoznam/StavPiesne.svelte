<script lang="ts">
	import { menoStavu, type Stav } from '#lib/zoznam.ts';

	let { stav }: { stav: Stav } = $props();
</script>

<span class="stav" style="--sc:var(--st-{stav})"><i></i>{menoStavu(stav)}</span>

<style>
	/* the words are darker than the dot, so they can be read on the tint */
	.stav { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 9px; border-radius: 8px; font-size: 13.5px; font-weight: 700; white-space: nowrap;
		background: color-mix(in srgb, var(--sc) 12%, white); border: 1px solid color-mix(in srgb, var(--sc) 40%, white); color: color-mix(in srgb, var(--sc) 62%, var(--toner)); }
	i { width: 9px; height: 9px; border-radius: 50%; background: var(--sc); }
</style>
