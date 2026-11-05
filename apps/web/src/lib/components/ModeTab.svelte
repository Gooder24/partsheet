<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MODES, modeOf, switchPath, type Mode } from '#lib/modes.ts';
	import ChevronDown from '~icons/iconoven/chevron-down';

	// the brand button: the tab of the current mode opens the four modes; keys 1 to 4 switch outside text fields
	let { mode }: { mode: Mode } = $props();
	let open = $state(false);
	let root: HTMLElement;
	const cur = $derived(modeOf(mode));

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
		const t = e.target as HTMLElement;
		if (e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable]')) return;
		const m = MODES.find((x) => x.key === e.key);
		if (m) { e.preventDefault(); open = false; goto(switchPath(page.url, m.id)); }
	}
</script>

<svelte:window {onkeydown} onclick={(e) => { if (open && !root.contains(e.target as Node)) open = false; }} />

<div class="mt" bind:this={root}>
	<button class="tab" style="--c:var(--{cur.color})" aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
		{cur.label}<ChevronDown class="chev" width="16" height="16" />
	</button>
	{#if open}
		<nav class="menu" aria-label="Módy">
			{#each MODES as m}
				{#if m.id === 'manager'}<hr />{/if}
				<a href={switchPath(page.url, m.id)} style="--c:var(--{m.color})" aria-current={m.id === mode ? 'page' : undefined} onclick={() => (open = false)}>
					<span class="tab mini" style="--c:var(--{m.color})"></span>
					<span><span class="nm">{m.label}</span><span class="ds">{m.hint}</span></span>
					<kbd>{m.key}</kbd>
				</a>
			{/each}
		</nav>
	{/if}
</div>

<style>
	.mt { position: relative; height: 100%; display: flex; align-items: flex-end; }
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
