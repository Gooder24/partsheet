<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import { DRUHY, ludi, spevnikov } from '#lib/spolocenstva.ts';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Spoločenstvá a miesta, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<div class="shell">
	<SpevnikyNav teraz="/spolocenstva">
		<p class="note">Spevník patrí spoločenstvu a miestu, kde sa z neho spieva. Bez miesta je prenosný.</p>
	</SpevnikyNav>
	<main class="spol">
		<h1 class="page">Spoločenstvá a miesta</h1>
		<div class="dva">
			<section>
				<h3 class="sec">Spoločenstvá</h3>
				{#if data.spolocenstva.length}
					<ul class="veci">
						{#each data.spolocenstva as s (s.id)}
							<li><a href="/spolocenstva/{s.id}"><b>{s.meno}</b><span>{ludi(s.ludi)}, {spevnikov(s.spevnikov)}</span></a>{#if s.moje}<span class="mk">si členom</span>{/if}</li>
						{/each}
					</ul>
				{:else}<p class="empty">Zatiaľ tu nie je žiadne spoločenstvo.</p>{/if}
				{#if page.data.user}
					<form method="POST" action="?/spolocenstvo" class="nove">
						<label class="f"><span>Nové spoločenstvo</span><input name="meno" required maxlength="80" autocomplete="off" defaultValue={form?.co === 'spolocenstvo' ? form.meno : ''} placeholder="napríklad Zbor OATA" /></label>
						<button class="btn pri">Založiť spoločenstvo</button>
						{#if form?.co === 'spolocenstvo'}<p class="err" role="alert">{form.error}</p>{/if}
					</form>
				{/if}
			</section>
			<section>
				<h3 class="sec">Miesta</h3>
				{#if data.miesta.length}
					<ul class="veci">
						{#each data.miesta as m (m.id)}
							<li><a href="/miesta/{m.id}"><b>{m.meno}</b><span>{[m.adresa, spevnikov(m.spevnikov)].filter(Boolean).join(', ')}</span></a><span class="mk">{DRUHY[m.druh]}</span></li>
						{/each}
					</ul>
				{:else}<p class="empty">Zatiaľ tu nie je žiadne miesto.</p>{/if}
				{#if page.data.user}
					<form method="POST" action="?/miesto" class="nove">
						<label class="f"><span>Nové miesto</span><input name="meno" required maxlength="80" autocomplete="off" defaultValue={form?.co === 'miesto' ? form.meno : ''} placeholder="napríklad Kostol sv. Barbory, Žilina" /></label>
						<label class="f druh"><span>Čo to je</span><select name="druh">{#each Object.entries(DRUHY) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select></label>
						<button class="btn pri">Založiť miesto</button>
						{#if form?.co === 'miesto'}<p class="err" role="alert">{form.error}</p>{/if}
					</form>
				{/if}
			</section>
		</div>
		{#if !page.data.user}<p class="note bez"><a class="lnk" href="/prihlasenie?spat=/spolocenstva">Prihlás sa</a> a založíš si svoje spoločenstvo aj miesto.</p>{/if}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
