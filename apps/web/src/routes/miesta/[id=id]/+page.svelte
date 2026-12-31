<script lang="ts">
	import '#lib/ds/inde.css';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import KnihyKde from '#lib/components/KnihyKde.svelte';
	import { DRUHY } from '#lib/spolocenstva.ts';
	import { toto } from '#lib/premietanie.svelte.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
	const p = $derived(data.premietac);
	let ja = $state('');
	onMount(() => {
		ja = toto().id;
		// whether the projector is on changes without this page
		const t = setInterval(() => { if (document.visibilityState === 'visible' && data.premietac) void invalidateAll(); }, 10_000);
		return () => clearInterval(t);
	});
	const toJa = $derived(!!p?.zariadenie && p.zariadenie.id === ja);
</script>

<svelte:head><title>{data.meno}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<div class="shell">
	<SpevnikyNav />
	<main class="spol">
		<a class="btn sm" href="/spolocenstva">Všetky miesta</a>
		<h1 class="page">{data.meno}</h1>
		<p class="when">{[DRUHY[data.druh], data.adresa].filter(Boolean).join(', ')}</p>
		<div class="dva">
			<section>
				<h3 class="sec">Spevníky</h3>
				<KnihyKde knihy={data.spevniky} ukaz="spolocenstvo" prazdne="Z tohto miesta zatiaľ nie je žiadny spevník." premietat={p?.kod ?? null} />
				{#if page.data.user && SITE.duchovne}<p class="add nova"><a class="btn pri sm" href="/manager/novy-program?miesto={data.id}">Nová omša alebo chvály</a></p>{/if}
			</section>
			{#if page.data.user}
				<section>
					<h3 class="sec">Premietač</h3>
					<p class="stav-p">
						{#if p?.zariadenie}{toJa ? `Premieta toto zariadenie (${p.zariadenie.meno})` : `Premieta ${p.zariadenie.meno}`}, {p.outputs ? 'obrazovka je zapnutá.' : 'teraz je vypnuté.'}
						{:else}Zatiaľ tu nepremieta žiadne zariadenie.{/if}
						{#if p?.from}Pripravené je {p.from}.{/if}
					</p>
					<form method="POST" action="?/premietat"><button class="btn pri velke">Premietať z tohto zariadenia</button></form>
					<p class="note">Notebook pri projektore alebo tablet zrkadlený na televízor. Zariadenie si miesto zapamätá a to, ktoré premietalo predtým, prestane.</p>
					{#if p}
						<p class="print"><a class="btn" href="/premietanie/{p.kod}">Ovládač</a> <a class="btn" href="/platno/{p.kod}/hudobnik">Pre hudobníkov</a></p>
						<dl class="adresy">
							<dt>Plátno na inom zariadení, bez prihlásenia</dt><dd>{data.host}/platno/{p.kod}?premietac</dd>
							<dt>Hudobníci, bez prihlásenia</dt><dd>{data.host}/platno/{p.hra}/hudobnik</dd>
						</dl>
					{:else}
						<form method="POST" action="?/pripravit" use:enhance><button class="btn">Pripraviť ovládač a adresy</button></form>
					{/if}
					<form method="POST" action="?/obrazovka" class="nove" use:enhance>
						<label class="f"><span>Obrazovka, ktorá ukazuje kód</span><input name="kod" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" defaultValue={form?.co === 'obrazovka' ? form.kod : ''} placeholder="napr. K7M2QP" /></label>
						<button class="btn">Dať sem</button>
						{#if form?.co === 'obrazovka'}{#if form.error}<p class="err" role="alert">{form.error}</p>{:else}<p class="note" role="status">Obrazovka premieta na tomto mieste.</p>{/if}{/if}
					</form>
				</section>
			{:else}
				<p class="note bez"><a class="lnk" href="/prihlasenie?spat={encodeURIComponent(page.url.pathname)}">Prihlás sa</a> a uvidíš premietač tohto miesta.</p>
			{/if}
		</div>
		{#if data.upravi}
			<details class="nastav" open={form?.co === 'upravit'}>
				<summary>Nastavenie miesta</summary>
				<form method="POST" action="?/upravit" class="polia" use:enhance={() => async ({ update }) => update({ reset: false })}>
					<label class="f"><span>Meno</span><input name="meno" required maxlength="80" defaultValue={data.meno} autocomplete="off" /></label>
					<label class="f"><span>Adresa</span><input name="adresa" maxlength="160" defaultValue={data.adresa} autocomplete="off" /></label>
					<label class="f"><span>Čo to je</span><select name="druh">{#each Object.entries(DRUHY) as [k, v] (k)}<option value={k} selected={k === data.druh}>{v}</option>{/each}</select></label>
					<button class="btn pri">Uložiť</button>
					{#if form?.co === 'upravit' && form.error}<p class="err" role="alert">{form.error}</p>{/if}
				</form>
				{#if data.zrusi}<form method="POST" action="?/zrusit" use:enhance={({ cancel }) => { if (!confirm(`Zrušiť miesto ${data.meno}? Jeho spevníky ostanú a budú prenosné.`)) cancel(); }}><button class="btn">Zrušiť miesto</button></form>{/if}
			</details>
		{/if}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
