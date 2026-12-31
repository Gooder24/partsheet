<script lang="ts">
	// The chords to what this device projects: one address for the notebook's own display, whichever place it is today
	// (the desktop opens it beside the plátno, features/premietanie.md).
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { naposledy } from '#lib/premietanie.svelte.ts';
	import { SITE } from '#lib/web.ts';

	onMount(() => {
		const kod = naposledy();
		// the clicker is plugged into this notebook: pressed while the chords have the keyboard, it moves the plátno too
		if (kod) try { localStorage.setItem(`partsheet.hudobnik.vedie.${kod}`, '1'); } catch { /* the button there does it */ }
		void goto(kod ? `/platno/${kod}/hudobnik` : '/platno/kde', { replace: true });
	});
</script>

<svelte:head><title>Akordy, {SITE.nazov}</title></svelte:head>
