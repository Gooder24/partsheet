<script lang="ts">
	import '#lib/ds/inde.css';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Header from '#lib/components/Header.svelte';
	import { CASTI, OBDOBIA, ORD, ROLY, TEMY, type Cast, type Obdobie, type Ord, type Rola, type Tema } from '#lib/program/typy.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, params }: PageProps = $props();
	const p = $derived(data.piesen);
	const z = untrack(() => data.piesen);
	let ord = $state<Ord | ''>(z.ord ?? '');
	let casti = $state<Cast[]>([...z.casti]);
	let obdobia = $state<Obdobie[]>([...z.obdobia]);
	let temy = $state<Tema[]>([...z.temy]);
	let chvaly = $state<Rola[]>([...z.chvaly]);
	let zivost = $state(z.zivost);
	let omsa = $state(z.omsa);
	let adoracia = $state(z.adoracia);
	let liturgicka = $state(z.liturgicka);
	let poznamka = $state(z.poznamka);
	let saving = $state(false);
	let form: HTMLFormElement;

	const ZIVOST = ['veľmi tichá', 'tichá', 'stredná', 'živá', 'veľmi živá'];
	const toggle = <T,>(l: T[], x: T, max = 9) => (l.includes(x) ? l.filter((y) => y !== x) : l.length < max ? [...l, x] : l);
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); }
	};
</script>

<svelte:head><title>Na čo sa hodí {p.title}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

{#snippet vyber(nadpis: string, co: Record<string, string>, zvolene: string[], klik: (k: string) => void, pomoc: string, poradie = true)}
	<div class="f" role="group" aria-label={nadpis}>
		<span>{nadpis}</span>
		<div class="chips">
			{#each Object.entries(co) as [k, t]}
				<button type="button" class="chip" aria-pressed={zvolene.includes(k)} onclick={() => klik(k)}>{#if poradie && zvolene.length > 1 && zvolene.includes(k)}<b class="num">{zvolene.indexOf(k) + 1}.</b>{/if}{t}</button>
			{/each}
		</div>
		<small class="help">{pomoc}</small>
	</div>
{/snippet}

<Header mode={params.mode} />
<main class="edit">
	<h2>Na čo sa hodí {p.title}</h2>
	<p class="when">{p.potvrdene ? 'Určil to človek.' : 'Určil to počítač.'} Podľa toho sa pieseň navrhuje do omší a chvál.</p>
	<form class="kam" method="POST" action="?/ulozit" bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
		<h3 class="sec">Omša</h3>
		<label class="tick"><input type="checkbox" name="omsa" bind:checked={omsa} /> Hodí sa do omše</label>
		{#if omsa}
			<label class="f uzke"><span>Časť omšového poriadku</span>
				<select name="ord" bind:value={ord}>
					<option value="">nie je, je to bežná pieseň</option>
					{#each Object.entries(ORD) as [k, t]}<option value={k}>{t}</option>{/each}
				</select>
			</label>
			{#if !ord}{@render vyber('Miesto v omši', CASTI, casti, (k) => (casti = toggle(casti, k as Cast)), 'Prvé zvolené je to najlepšie.')}{/if}
			<label class="tick"><input type="checkbox" name="liturgicka" bind:checked={liturgicka} /> Liturgická, navrhuje sa aj k číslam z JKS</label>
		{/if}
		<h3 class="sec">Chvály a adorácia</h3>
		{@render vyber('Miesto v chválach', ROLY, chvaly, (k) => (chvaly = toggle(chvaly, k as Rola, 5)), 'Prvé zvolené je to najlepšie, najviac päť.')}
		<label class="tick"><input type="checkbox" name="adoracia" bind:checked={adoracia} /> Hodí sa pred vystavenú Sviatosť</label>
		<h3 class="sec">Kedy a o čom</h3>
		{@render vyber('Len v období', OBDOBIA, obdobia, (k) => (obdobia = toggle(obdobia, k as Obdobie)), 'Bez výberu sa spieva celý rok.', false)}
		{@render vyber('Téma', TEMY, temy, (k) => (temy = toggle(temy, k as Tema, 5)), 'Prvá zvolená je hlavná, najviac päť.')}
		<div class="f"><span id="lz">Živosť</span>
			<div class="seg" role="radiogroup" aria-labelledby="lz">
				{#each ZIVOST as t, i}<label class:on={zivost === i + 1}><input type="radio" name="zivost" value={i + 1} bind:group={zivost} />{t}</label>{/each}
			</div>
		</div>
		<label class="f uzke"><span>Poznámka</span><input name="poznamka" bind:value={poznamka} maxlength="200" autocomplete="off" placeholder="napr. len na svadbu" /></label>
		{#if omsa && !ord}<input type="hidden" name="casti" value={casti.join(',')} />{/if}
		<input type="hidden" name="obdobia" value={obdobia.join(',')} />
		<input type="hidden" name="temy" value={temy.join(',')} />
		<input type="hidden" name="chvaly" value={chvaly.join(',')} />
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
	.kam h3{margin:14px 0 0}
	.kam h3:first-child{margin-top:0}
	.chips{gap:6px}
	.chip{height:38px;padding:0 13px;border-radius:10px;font:400 15px var(--text);color:var(--toner);cursor:pointer}
	.chip[aria-pressed=true]{color:var(--papier)}
	.chip b{margin-right:4px}
	.tick{display:flex;align-items:center;gap:10px;min-height:32px;font-size:15.5px;cursor:pointer;align-self:flex-start}
	.tick input{width:20px;height:20px;accent-color:var(--toner)}
	.uzke{max-width:420px}
	select{height:48px;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier);color:var(--toner);font:400 16px var(--text);padding:0 10px}
	.help{font-size:13.5px;color:var(--sivy)}
	.seg{align-self:flex-start;flex-wrap:wrap}
	.seg label{position:relative;height:38px;padding:0 14px;border-radius:7px;display:flex;align-items:center;font-size:15px;color:var(--toner);cursor:pointer}
	.seg label:hover{background:var(--stol)}
	.seg label.on{background:var(--toner);color:var(--papier);font-weight:700}
	.seg input{position:absolute;inset:0;min-height:0;opacity:0;cursor:pointer}
	.seg label:focus-within{outline:3px solid var(--toner);outline-offset:2px}
	.act{display:flex;flex-wrap:wrap;gap:10px;position:sticky;bottom:0;z-index:2;background:var(--stol);border-top:1px solid var(--linka);padding:10px 0;margin-top:8px}
	.kam :is(input,select,button){scroll-margin-bottom:84px}
	@media (hover:none){.act kbd{display:none}}
</style>
