<script lang="ts">
	// The words of a plátno for a production, which lays them over its own pictures: nothing but the words, on a
	// transparent background for a browser input in vMix or a browser source in OBS, or on black or green for a
	// computer that goes into a switcher (luma or chroma key). It follows the plátno and is never a control: no keys,
	// no menu, no code. The address says the rest: ?ako=plne puts the words in the middle of the whole picture (the
	// default is the lower third), ?pozadie=cierna or zelena paints the background.
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { page } from '$app/state';
	import { connect } from '#lib/premietanie.svelte.ts';
	import { stepAt, wordSize } from '#lib/premietanie.ts';
	import { vystupPozadie, type VystupPozadie } from '#lib/vystup.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const live = connect(data.kod, 'vystup');
	const stav = $derived(live.stav);
	const song = $derived(stav ? live.program[stav.pos.song] : undefined);
	const step = $derived(stav && !stav.blank ? stepAt(live.program, stav.pos) : null);

	let ako = $state<'dole' | 'plne'>('dole');
	let pozadie = $state<VystupPozadie>('priehladne');
	let widthOf = $state<((text: string) => number) | null>(null);
	let w = $state(0);
	let h = $state(0);
	const size = $derived(wordSize(song, widthOf, w, h, ako, stav?.look.pismo));

	onMount(() => {
		ako = page.url.searchParams.get('ako') === 'plne' ? 'plne' : 'dole';
		pozadie = vystupPozadie(page.url.searchParams.get('pozadie'));
		document.fonts.load('700 100px "Atkinson Hyperlegible Next"').finally(() => {
			const ctx = document.createElement('canvas').getContext('2d');
			if (!ctx) return;
			ctx.font = '700 100px "Atkinson Hyperlegible Next", sans-serif';
			widthOf = (text) => ctx.measureText(text).width / 100;
		});
		// a code nobody knows stays an empty picture: a production must never show a pairing screen
		if (!data.known) return;
		live.open();
		return live.close;
	});
	const slova = $derived(stav ? `${stav.queue[stav.pos.song]}:${stav.pos.step}:${stav.blank}` : '');
</script>

<svelte:head><title>{stav?.name ?? 'Plátno'}, výstup, Partsheet</title></svelte:head>

<div class="vystup {ako} {pozadie}" bind:clientWidth={w} bind:clientHeight={h} data-pozadie={pozadie}>
	{#key slova}
		<div class="slova" style="font-size:{size}px" transition:fade={{ duration: 160 }}>
			{#if step}{#each step.lines as l}<p>{l}</p>{/each}{/if}
		</div>
	{/key}
</div>

<style>
	/* the page itself is see-through: vMix and OBS lay what is transparent over their own picture */
	:global(html:has(.vystup)), :global(body:has(.vystup)), :global(.ps:has(.vystup)){background:transparent}
	.vystup{position:fixed;inset:0;overflow:hidden;color:#fff;font-family:var(--text);cursor:none;user-select:none}
	.vystup.cierna{background:#000}
	.vystup.zelena{background:#00B140}
	.slova{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
		font-weight:700;line-height:1.22;padding:0 5vw}
	.slova p{white-space:nowrap}
	/* over a picture the words need a shadow; a key would cut it out of black or green, and leave a dark edge */
	.priehladne .slova{text-shadow:0 .04em 0 rgba(0,0,0,.6),0 0 .5em rgba(0,0,0,.65)}
	.dole .slova{justify-content:flex-end;padding-bottom:5vh}
	@media (prefers-reduced-motion:reduce){.slova{transition:none}}
</style>
