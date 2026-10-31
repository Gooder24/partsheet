<script lang="ts">
	import { modeOf, isSongMode, type Mode } from '#lib/modes.ts';
	import ModeTab from './ModeTab.svelte';
	import Search from '~icons/iconoven/search';

	let { mode, q = '' }: { mode: Mode; q?: string } = $props();
	// the manager has no library of its own; a search from there lands in Akordy
	const target = $derived(isSongMode(mode) ? mode : 'chords');
	let input: HTMLInputElement;
	const onkeydown = (e: KeyboardEvent) => {
		if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) { e.preventDefault(); input.focus(); }
	};
</script>

<svelte:window {onkeydown} />

<header class="bar" style="--c:var(--{modeOf(mode).color})">
	<div class="brand">
		<a class="wordmark" href="/">Partsheet</a>
		<ModeTab {mode} />
	</div>
	<form class="search" action="/{target}" method="get" role="search">
		<Search width="17" height="17" aria-hidden="true" />
		<input bind:this={input} name="q" value={q} placeholder="Hľadaj názov alebo riadok z refrénu" aria-label="Hľadať piesne" autocomplete="off" />
		<kbd>/</kbd>
	</form>
	<div class="who"><span>Zbor Mustangy</span></div>
</header>
