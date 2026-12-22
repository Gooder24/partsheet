<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MODES, modeOf, switchPath, type Mode } from '#lib/modes.ts';
	import ChevronDown from '~icons/iconoven/chevron-down';
	import Settings from '~icons/iconoven/settings';

	// the brand button: the tab of the current mode opens the five modes; keys 1 to 5 switch outside text fields
	let { mode }: { mode: Mode } = $props();
	let open = $state(false);
	// a tap before the page runs would do nothing (found 7. 11. in Safari); disabled until then, so it waits instead
	let ready = $state(false);
	onMount(() => (ready = true));
	let root: HTMLElement;
	const cur = $derived(modeOf(mode));
	// Dvorište: a visitor has Texty and Zoznam, the other modes are behind signing in (hooks.server.ts)
	const modes = $derived(MODES.filter((m) => page.data.user || m.id === 'lyrics' || m.id === 'zoznam'));

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
		const t = e.target as HTMLElement;
		// a page that used the key itself (the notes editor's 1 to 7) has prevented it already
		if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable]')) return;
		const m = modes.find((x) => x.key === e.key);
		if (m) { e.preventDefault(); open = false; goto(switchPath(page.url, m.id)); }
	}
</script>

<!-- a tap beside the open menu only closes it; in the capture phase, before the card under it opens its song -->
<svelte:window {onkeydown} onclickcapture={(e) => { if (open && !root.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); open = false; } }} />

<div class="mt" bind:this={root}>
	<button class="tab" style="--c:var(--{cur.color})" aria-haspopup="menu" aria-expanded={open} disabled={!ready} onclick={() => (open = !open)}>
		{cur.label}<ChevronDown class="chev" width="16" height="16" />
	</button>
	{#if open}
		<nav class="menu" aria-label="Módy">
			{#each modes as m}
				{#if m.id === 'manager'}<hr />{/if}
				<a href={switchPath(page.url, m.id)} style="--c:var(--{m.color})" aria-current={m.id === mode ? 'page' : undefined} onclick={() => (open = false)}>
					<span class="tab mini" style="--c:var(--{m.color})"></span>
					<span><span class="nm">{m.label}</span><span class="ds">{m.hint}</span></span>
					<kbd>{m.key}</kbd>
				</a>
			{/each}
			<hr />
			<a href="/nastavenia?od={mode}" style="--c:var(--linka)" aria-current={page.url.pathname === '/nastavenia' ? 'page' : undefined} onclick={() => (open = false)}>
				<span class="ico"><Settings width="24" height="24" aria-hidden="true" /></span>
				<span><span class="nm">Nastavenia</span><span class="ds">{page.data.user ? `Prihlásený: ${page.data.user.name}` : 'Prihlásenie a čo vidíš pri piesňach'}</span></span>
			</a>
		</nav>
	{/if}
</div>

<style>
	.mt { position: relative; height: 100%; display: flex; align-items: flex-end; }
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
