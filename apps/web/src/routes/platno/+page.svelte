<script lang="ts">
	import '#lib/ds/inde.css';
	// /platno is the one address typed into the computer by the projector. It goes to the screen this browser already
	// is, or asks for a new code and shows it.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { SITE } from '#lib/web.ts';

	let failed = $state(false);
	let again: ReturnType<typeof setTimeout> | undefined;
	async function start() {
		clearTimeout(again);
		failed = false;
		let kod: string | null = null;
		try { kod = localStorage.getItem('partsheet.platno'); } catch { /* no storage: a new code every time */ }
		if (!kod) {
			try {
				const res = await fetch('/platno', { method: 'POST' });
				if (!res.ok) throw new Error(String(res.status));
				({ kod } = await res.json());
				try { localStorage.setItem('partsheet.platno', kod!); } catch { /* shown this once */ }
			} catch {
				// nobody stands by the projector to press a button: it asks again by itself
				failed = true;
				again = setTimeout(start, 5000);
				return;
			}
		}
		await goto(`/platno/${kod}${page.url.search}`, { replace: true });
	}
	onMount(() => {
		void start();
		return () => clearTimeout(again);
	});
</script>

<svelte:head><title>Plátno, {SITE.nazov}</title></svelte:head>

<main class="caka">
	{#if failed}
		<p>Plátno sa nevie spojiť so serverom. Skúša to znova samo.</p>
		<button class="btn" onclick={start}>Skúsiť znova</button>
	{:else}
		<p>Pripravujem plátno.</p>
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.caka{position:fixed;inset:0;background:#000;color:#fff;display:grid;place-content:center;justify-items:center;gap:18px;font-size:22px}
</style>
