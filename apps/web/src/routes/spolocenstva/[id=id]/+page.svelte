<script lang="ts">
	import '#lib/ds/inde.css';
	import { enhance } from '$app/forms';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import KnihyKde from '#lib/components/KnihyKde.svelte';
	import { ludi } from '#lib/spolocenstva.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
	let skopirovane = $state(false);
	let pole = $state<HTMLInputElement>();
	async function kopiruj() {
		pole?.select();
		try { await navigator.clipboard.writeText(data.pozvanka!); skopirovane = true; } catch { /* the address is selected, the person copies it */ }
	}
</script>

<svelte:head><title>{data.meno}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<div class="shell">
	<SpevnikyNav />
	<main class="spol">
		<a class="btn sm" href="/spolocenstva">Všetky spoločenstvá</a>
		<h1 class="page">{data.meno}</h1>
		<p class="when">{[data.popis, ludi(data.pocet)].filter(Boolean).join(', ')}</p>
		<div class="dva">
			<section>
				<h3 class="sec">Spevníky</h3>
				<KnihyKde knihy={data.spevniky} ukaz="miesto" prazdne="Spoločenstvo zatiaľ nemá žiadny spevník." />
				{#if data.clen}<p class="add">{#if SITE.duchovne}<a class="btn pri sm" href="/manager/novy-program">Nová omša alebo chvály</a>{/if} <a class="btn sm" href="/manager/novy">Nový spevník</a></p>{/if}
			</section>
			{#if data.ludia}
				<section>
					<h3 class="sec">Ľudia</h3>
					<ul class="ludia">
						{#each data.ludia as c (c.i)}
							<li>
								<span class="kto"><b>{c.meno}</b><span>{c.spravca ? 'spravuje' : c.id ? '' : 'bez účtu'}</span></span>
								{#if data.spravuje}
									{#if c.id}<form method="POST" action="?/spravca" use:enhance><input type="hidden" name="kto" value={c.i} /><input type="hidden" name="meno" value={c.meno} /><input type="hidden" name="ano" value={c.spravca ? '' : '1'} />
										<button class="btn sm" aria-label="{c.meno}: {c.spravca ? 'prestane spravovať' : 'bude spravovať'}">{c.spravca ? 'Zobrať správu' : 'Dať správu'}</button></form>{/if}
									<form method="POST" action="?/odobrat" use:enhance={({ cancel }) => { if (!confirm(`Odobrať ${c.meno} zo spoločenstva ${data.meno}?`)) cancel(); }}><input type="hidden" name="kto" value={c.i} /><input type="hidden" name="meno" value={c.meno} />
										<button class="btn sm" aria-label="Odobrať: {c.meno}">Odobrať</button></form>
								{/if}
							</li>
						{/each}
					</ul>
					{#if form?.co === 'ludia' && form.error}<p class="err" role="alert">{form.error}</p>{/if}
					{#if data.spravuje}
						<form method="POST" action="?/pridat" class="nove" use:enhance>
							<label class="f"><span>Pridať človeka</span><input name="koho" required maxlength="80" autocomplete="off" placeholder="meno účtu, alebo len meno" /></label>
							<button class="btn">Pridať</button>
						</form>
					{/if}
					<h3 class="sec">Pozvánka</h3>
					<div class="nove">
						<label class="f"><span>Odkaz, ktorým sa človek pridá sám</span><input readonly value={data.pozvanka} bind:this={pole} onfocus={(e) => e.currentTarget.select()} /></label>
						<button class="btn" type="button" onclick={kopiruj}>{skopirovane ? 'Skopírované' : 'Kopírovať'}</button>
					</div>
					{#if data.spravuje}<form method="POST" action="?/pozvanka" use:enhance={({ cancel }) => { if (!confirm('Starý odkaz prestane platiť. Vytvoriť nový?')) cancel(); return async ({ update }) => { skopirovane = false; await update(); }; }}><button class="btn sm">Nový odkaz</button></form>{/if}
					<p class="note">{SITE.ucty ? 'Kto účet nemá, založí si ho cez tento odkaz.' : 'Človek sa prihlási účtom zo spevnik.mustangy.sk.'} V zozname môže byť aj len menom.</p>
				</section>
			{/if}
		</div>
		{#if data.spravuje}
			<details class="nastav" open={form?.co === 'upravit'}>
				<summary>Nastavenie spoločenstva</summary>
				<form method="POST" action="?/upravit" class="polia" use:enhance={() => async ({ update }) => update({ reset: false })}>
					<label class="f"><span>Meno</span><input name="meno" required maxlength="80" defaultValue={data.meno} autocomplete="off" /></label>
					<label class="f"><span>Popis</span><input name="popis" maxlength="300" defaultValue={data.popis} autocomplete="off" /></label>
					<button class="btn pri">Uložiť</button>
					{#if form?.co === 'upravit' && form.error}<p class="err" role="alert">{form.error}</p>{/if}
				</form>
				<form method="POST" action="?/zrusit" use:enhance={({ cancel }) => { if (!confirm(`Zrušiť spoločenstvo ${data.meno}? Jeho spevníky ostanú, len nebudú patriť nikomu.`)) cancel(); }}><button class="btn">Zrušiť spoločenstvo</button></form>
			</details>
		{/if}
		{#if data.clen}<form class="odist" method="POST" action="?/odist" use:enhance={({ cancel }) => { if (!confirm(`Odísť zo spoločenstva ${data.meno}?`)) cancel(); }}><button class="btn sm">Odísť zo spoločenstva</button></form>{/if}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
