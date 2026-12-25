<script lang="ts">
	import { flushSync, onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { FIRST, modeOf, isSongMode, type Mode } from '#lib/modes.ts';
	import ModeTab from './ModeTab.svelte';
	import Search from '~icons/iconoven/search';
	import { SITE } from '#lib/web.ts';

	// list: a page whose main thing is a list (library, Spevníky). On a phone its search field is a card under
	// the coloured line; elsewhere (a song, Nastavenia) the field waits behind the magnifier so the page keeps its height.
	let { mode, q = '', list = false }: { mode: Mode; q?: string; list?: boolean } = $props();
	// the manager has no library of its own; a search from there lands in Akordy (Texty where a visitor reads only those). Zoznam searches its catalogue.
	const target = $derived(isSongMode(mode) || mode === 'zoznam' ? mode : FIRST);
	let input: HTMLInputElement;
	let open = $state(false);
	// a tap before the page runs would do nothing; disabled until then, so it waits instead
	let ready = $state(false);
	onMount(() => (ready = true));
	// defaultValue, not value: starting the page would wipe what someone typed before it ran. A later
	// search or tag link changes q, and the field follows it.
	let seen = untrack(() => q);
	$effect(() => {
		if (q !== seen) input.value = seen = q;
	});

	// focus inside the tap itself, or iOS opens no keyboard
	function openSearch() {
		flushSync(() => (open = true));
		input.focus();
	}
	const onkeydown = (e: KeyboardEvent) => {
		if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) { e.preventDefault(); openSearch(); }
		if (e.key === 'Escape' && open) open = false;
	};
</script>

<svelte:window {onkeydown} />

<header class="bar" class:list class:open style="--c:var(--{modeOf(mode).color})">
	<div class="brand">
		<a class="wordmark" href="/">{SITE.nazov}</a>
		<ModeTab {mode} />
	</div>
	<form class="search" action="/{target}" method="get" role="search">
		<Search width="17" height="17" aria-hidden="true" />
		<input bind:this={input} name="q" defaultValue={q} placeholder={mode === 'zoznam' ? 'Názov, interpret alebo #49' : 'Hľadaj'} aria-label="Hľadať piesne" autocomplete="off" enterkeyhint="search" />
		<kbd>/</kbd>
	</form>
	{#if !list}
		<button type="button" class="lupa" aria-label="Hľadať" disabled={!ready} onclick={openSearch}><Search width="20" height="20" aria-hidden="true" /></button>
		<button type="button" class="zrusit" onclick={() => (open = false)}>Zrušiť</button>
	{/if}
	<div class="who">
		{#if SITE.kto}<span>{SITE.kto}</span>{/if}
		{#if page.data.user}<a class="me" href="/nastavenia?od={mode}">{page.data.user.name}</a>
		{:else}<a class="lnk" href="/prihlasenie?spat={encodeURIComponent(page.url.pathname + page.url.search)}">Prihlásiť</a>{/if}
	</div>
</header>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
