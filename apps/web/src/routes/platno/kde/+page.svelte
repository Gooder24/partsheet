<script lang="ts">
	import '#lib/ds/inde.css';
	// The question a notebook asks when a projector is plugged into it. The answer turns this very window into the plátno:
	// full screen, and on Karchi's notebook the desktop moves it over to the projector when it stops being the question.
	import { onMount } from 'svelte';
	import { deserialize } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { budemPremietat, naposledy, pamatajPlatno, zabudniPlatno } from '#lib/premietanie.svelte.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	const n = (k: number) => `${k} ${k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní'}`;
	let tu = $state<string | null>(null);
	let chyba = $state('');
	let ide = $state(false);
	let nezavrelo = $state(false);
	// where this device projected last is most likely the answer again
	const miesta = $derived([...data.miesta].sort((a, b) => Number(!!tu && b.kod === tu) - Number(!!tu && a.kod === tu)));
	onMount(() => { tu = naposledy(); });

	const cela = () => void document.documentElement.requestFullscreen?.().catch(() => { /* the desktop does it, or F */ });
	async function premietaj(m: (typeof miesta)[number]) {
		if (ide) return;
		ide = true;
		chyba = '';
		cela();
		let { kod } = m;
		if (!kod) {
			const form = new FormData();
			form.set('id', String(m.id));
			const res = await fetch('?/pripravit', { method: 'POST', body: form, headers: { 'x-sveltekit-action': 'true' } }).then(async (r) => deserialize(await r.text())).catch(() => null);
			kod = res?.type === 'success' ? String(res.data?.kod ?? '') || null : null;
		}
		if (!kod) {
			ide = false;
			if (document.fullscreenElement) void document.exitFullscreen();
			return void (chyba = `${m.meno} sa teraz nedá pripraviť. Skontroluj internet a skús to znova.`);
		}
		pamatajPlatno(kod);
		await goto(`/platno/${kod}?premietac=1`, { replace: true });
	}
	// somewhere that is not on the list: a screen of its own, which shows a code to type into the phone
	async function inde() {
		cela();
		zabudniPlatno();
		budemPremietat(null);
		await goto('/platno', { replace: true });
	}
	function nic() {
		window.close();
		// a tab opened by hand does not close itself
		setTimeout(() => (nezavrelo = true), 300);
	}
</script>

<svelte:head><title>Kde premietaš?, {SITE.nazov}</title></svelte:head>

<main class="kde">
	<h1 class="page">Kde premietaš?</h1>
	{#if page.data.user}
		<ul>
			{#each miesta as m (m.id)}
				<li><button onclick={() => premietaj(m)} disabled={ide}>
					<b>{m.meno}</b>
					<span>{m.piesni ? `${n(m.piesni)} v programe${m.from ? `, ${m.from}` : ''}` : 'bez programu'}</span>
					{#if tu && m.kod === tu}<span class="naposledy">naposledy</span>{/if}
				</button></li>
			{/each}
		</ul>
	{:else}
		<p class="intro">Prihlás sa a uvidíš svoje miesta aj s programom.</p>
		<a class="btn pri" href="/prihlasenie?spat=/platno/kde">Prihlásiť</a>
	{/if}
	{#if chyba}<p class="err" role="alert">{chyba}</p>{/if}
	<p class="ine">
		<button class="btn" onclick={inde} disabled={ide}>Inde, ukáž kód</button>
		<button class="btn" onclick={nic} disabled={ide}>Nepremietam</button>
	</p>
	{#if nezavrelo}<p class="note" role="status">Toto okno môžeš zavrieť.</p>{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.kde{max-width:680px;margin:0 auto;padding:40px 20px 60px}
	.kde h1{margin-bottom:22px}
	.kde ul{list-style:none;display:flex;flex-direction:column;gap:10px}
	.kde li button{position:relative;display:grid;gap:3px;width:100%;text-align:left;cursor:pointer;font:400 16px/1.4 var(--text);color:var(--toner);background:var(--papier);border:1px solid var(--linka);border-radius:10px;padding:16px 18px;transition:border-color var(--pohyb)}
	.kde li button:hover{border-color:var(--sivy)}
	.kde li button:disabled{opacity:.6;cursor:default}
	.kde b{font:800 23px/1.15 var(--display)}
	.kde span{font-size:15px;color:var(--sivy)}
	.kde .naposledy{color:var(--toner);font-weight:700}
	.ine{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
	.err{margin-top:16px}
</style>
