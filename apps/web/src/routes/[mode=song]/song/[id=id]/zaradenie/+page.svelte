<script lang="ts">
	import '#lib/ds/inde.css';
	import { enhance } from '$app/forms';
	import Header from '#lib/components/Header.svelte';
	import ZaradeniePolia from '#lib/components/ZaradeniePolia.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, params }: PageProps = $props();
	const p = $derived(data.piesen);
	let saving = $state(false);
	let form: HTMLFormElement;
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); }
	};
</script>

<svelte:head><title>Zaradenie piesne {p.title}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

<Header mode={params.mode} />
<main class="edit">
	<h2>Zaradenie piesne {p.title}</h2>
	<p class="when">{p.potvrdene ? 'Určil ho človek.' : 'Určil ho počítač.'} Podľa neho pieseň nájdeš v knižnici a navrhuje sa do omší a chvál.</p>
	<form class="kam" method="POST" action="?/ulozit" bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
		{#key p.id}<ZaradeniePolia zaradenie={p} />{/key}
		<div class="act">
			<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'}<kbd>Ctrl S</kbd></button>
			<a class="btn" href="/{params.mode}/song/{p.id}">Zrušiť</a>
			{#if p.clovek}<button class="btn" formaction="?/navrh">Vrátiť, čo určil počítač</button>{/if}
		</div>
	</form>
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.kam{display:flex;flex-direction:column;gap:14px;max-width:820px}
	.act{display:flex;flex-wrap:wrap;gap:10px;position:sticky;bottom:0;z-index:2;background:var(--stol);border-top:1px solid var(--linka);padding:10px 0;margin-top:8px}
	.kam :global(:is(input,button)){scroll-margin-bottom:84px}
	@media (hover:none){.act kbd{display:none}}
</style>
