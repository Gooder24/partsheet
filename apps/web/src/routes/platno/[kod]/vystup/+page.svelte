<script lang="ts">
	// The words of a plátno for a production, which lays them over its own pictures: nothing but the words, on a
	// transparent background for a browser input in vMix or a browser source in OBS, or on black or green for a
	// computer that goes into a switcher (luma or chroma key). It follows the plátno and is never a control: no keys,
	// no menu, no code. The address says the rest: ?ako=plne puts the words in the middle of the whole picture (the
	// default is the lower third), ?pozadie=cierna or zelena paints the background.
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import Snimka from '#lib/components/Snimka.svelte';
	import Zdroj from '#lib/components/Zdroj.svelte';
	import { connect, sirkaTextu } from '#lib/premietanie.svelte.ts';
	import { stepAt, wordSize } from '#lib/premietanie.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const live = connect(data.kod, 'vystup');
	const stav = $derived(live.stav);
	const song = $derived(stav ? live.program[stav.pos.song] : undefined);
	const step = $derived(stav && !stav.blank ? stepAt(live.program, stav.pos) : null);

	const ako = $derived(data.ako);
	const pozadie = $derived(data.pozadie);
	let widthOf = $state<((text: string) => number) | null>(null);
	let w = $state(0);
	let h = $state(0);
	const size = $derived(wordSize(song, widthOf, w, h, ako, stav?.look.pismo));

	onMount(() => {
		sirkaTextu((f) => (widthOf = f));
		// a code nobody knows stays an empty picture: a production must never show a pairing screen
		if (!data.known) return;
		live.open();
		return live.close;
	});
	const slova = $derived(stav ? `${stav.queue[stav.pos.song]}:${stav.pos.step}:${stav.blank}` : '');
</script>

<svelte:head><title>{stav?.name ?? 'Plátno'}, výstup, {SITE.nazov}</title></svelte:head>

<div class="vystup {ako} {pozadie}" bind:clientWidth={w} bind:clientHeight={h} data-pozadie={pozadie}>
	{#key slova}
		<div class="slova" style="font-size:{size}px" transition:fade={{ duration: 160 }}>
			{#if step}<Snimka {step} />{/if}
		</div>
		<Zdroj zdroj={step?.zdroj} />
	{/key}
</div>

<style>
	/* the page itself is see-through: vMix and OBS lay what is transparent over their own picture */
	:global(html:has(.vystup)), :global(body:has(.vystup)), :global(.ps:has(.vystup)){background:transparent}
	.vystup{position:fixed;inset:0;overflow:hidden;color:#fff;font-family:var(--text);cursor:none;user-select:none}
	.vystup:not(.priehladne){--tien:none}
	.vystup.cierna{background:#000}
	.vystup.zelena{background:#00B140}
	.slova{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
		font-weight:700;line-height:1.22;padding:0 5vw}
	/* over a picture the words need a shadow; a key would cut it out of black or green, and leave a dark edge */
	.priehladne .slova{text-shadow:0 .04em 0 rgba(0,0,0,.6),0 0 .5em rgba(0,0,0,.65)}
	.dole .slova{justify-content:flex-end;padding-bottom:5vh}
	@media (prefers-reduced-motion:reduce){.slova{transition:none}}
</style>
