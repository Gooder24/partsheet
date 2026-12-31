<script lang="ts">
	// What is being projected right now, with the way to its chords and words, which go with the plátno. Asked for again while the
	// page is looked at, so it comes and goes by itself; without a signal there is nothing to say.
	import { onMount } from 'svelte';

	let ide = $state.raw<{ hra: string; name: string; from: string | null }[]>([]);
	const zisti = async () => {
		if (document.visibilityState !== 'visible') return;
		ide = await fetch('/premietanie/teraz.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : []), () => []);
	};
	onMount(() => {
		void zisti();
		const t = setInterval(() => void zisti(), 20_000);
		return () => clearInterval(t);
	});
</script>

<svelte:document onvisibilitychange={zisti} />

{#each ide as p (p.hra)}
	<section class="teraz" aria-label="Práve sa premieta">
		<p><span>Práve sa premieta</span><b>{p.name}</b>{#if p.from && p.from !== p.name}<span>{p.from}</span>{/if}</p>
		<a class="btn pri" href="/platno/{p.hra}/hudobnik">Pripojiť sa</a>
	</section>
{/each}

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.teraz{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 20px;margin:16px 0 22px;padding:14px 16px;background:var(--papier);border:1.5px solid var(--toner);border-radius:10px}
	p{display:grid;gap:3px;min-width:0;margin:0}
	b{font:800 23px/1.1 var(--display)}
	span{font-size:14.5px;color:var(--sivy)}
	:global(.ps) .teraz .btn{height:48px}
	@media (max-width:600px){:global(.ps) .teraz .btn{flex:1;justify-content:center}}
</style>
