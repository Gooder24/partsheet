<script lang="ts" module>
	import type { Zaradenie } from '#lib/program/typy.ts';
	export const NEZARADENA: Zaradenie = { ord: null, casti: [], obdobia: [], temy: [], chvaly: [], zivost: 3, adoracia: false, poznamka: '' };
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { CASTI, OBDOBIA, ORD, ROLY, TEMY, type Cast, type Obdobie, type Ord, type Rola, type Tema } from '#lib/program/typy.ts';

	// Where a song fits, as fields of a form: in the song's editor and on its own page (…/zaradenie). A song is either
	// liturgical, then only the part of the Mass is asked, or an ordinary one.
	// The form says zaradenie=zmenene once a person touched something, so an edit of the words does not make the computer's
	// guess theirs (lib/server/zaradenie.ts ulozSPiesnou).
	let { zaradenie }: { zaradenie: Zaradenie } = $props();
	const z = untrack(() => zaradenie);
	let liturgicka = $state(!!z.ord);
	let ord = $state<Ord>(z.ord ?? 'kyrie');
	let casti = $state<Cast[]>([...z.casti]);
	let adoracia = $state(z.adoracia);
	let chvaly = $state<Rola[]>([...z.chvaly]);
	let obdobia = $state<Obdobie[]>([...z.obdobia]);
	let temy = $state<Tema[]>([...z.temy]);
	let zivost = $state(z.zivost);
	let poznamka = $state(z.poznamka);
	let zmenene = $state(false);

	const ZIVOST = ['veľmi tichá', 'tichá', 'stredná', 'živá', 'veľmi živá'];
	// ordinary time is every other day: a song without a season is sung then too
	const { cez_rok: _, ...OBDOBIA_NA_VYBER } = OBDOBIA;
	const toggle = <T,>(l: T[], x: T, max = 9) => (l.includes(x) ? l.filter((y) => y !== x) : l.length < max ? [...l, x] : l);
	const zmen = (f: () => void) => { f(); zmenene = true; };
</script>

{#snippet cip(nazov: string, zvoleny: boolean, klik: () => void, poradie = 0)}
	<button type="button" class="chip" aria-pressed={zvoleny} onclick={() => zmen(klik)}>{#if poradie}<b class="num">{poradie}.</b>{/if}{nazov}</button>
{/snippet}

<div class="zar">
	<div class="f" role="group" aria-label="Druh">
		<span>Druh</span>
		<div class="chips">
			{@render cip('Pieseň', !liturgicka, () => (liturgicka = false))}
			{@render cip('Liturgická', liturgicka, () => (liturgicka = true))}
		</div>
	</div>
	{#if liturgicka}
		<div class="f" role="group" aria-label="Časť omše">
			<span>Časť omše</span>
			<div class="chips">{#each Object.entries(ORD) as [k, t]}{@render cip(t, ord === k, () => (ord = k as Ord))}{/each}</div>
		</div>
	{:else}
		<div class="f" role="group" aria-label="Kedy">
			<span>Kedy</span>
			<div class="chips">
				{#each Object.entries(CASTI) as [k, t]}{@render cip(t, casti.includes(k as Cast), () => (casti = toggle(casti, k as Cast)), casti.length > 1 ? casti.indexOf(k as Cast) + 1 : 0)}{/each}
				{@render cip('adorácia', adoracia, () => (adoracia = !adoracia))}
				{@render cip('chvály', chvaly.length > 0, () => (chvaly = chvaly.length ? [] : ['chvala']))}
			</div>
			<small class="help">Koľko chceš. Číslo 1 je miesto v omši, na ktoré sa hodí najviac.</small>
		</div>
		{#if chvaly.length}
			<div class="f" role="group" aria-label="Miesto v chválach">
				<span>Miesto v chválach</span>
				<div class="chips">{#each Object.entries(ROLY) as [k, t]}{@render cip(t, chvaly.includes(k as Rola), () => (chvaly = toggle(chvaly, k as Rola, 5)), chvaly.length > 1 ? chvaly.indexOf(k as Rola) + 1 : 0)}{/each}</div>
				<small class="help">Štítok chvály má pieseň, keď je prvé otvorenie, chvála, vďaka alebo poklona.</small>
			</div>
		{/if}
		<div class="f" role="group" aria-label="Téma">
			<span>Téma</span>
			<div class="chips">{#each Object.entries(TEMY) as [k, t]}{@render cip(t, temy.includes(k as Tema), () => (temy = toggle(temy, k as Tema, 5)), temy.length > 1 ? temy.indexOf(k as Tema) + 1 : 0)}{/each}</div>
			<small class="help">Najviac päť, číslo 1 je hlavná.</small>
		</div>
	{/if}
	<div class="f" role="group" aria-label="Len v období">
		<span>Len v období</span>
		<div class="chips">{#each Object.entries(OBDOBIA_NA_VYBER) as [k, t]}{@render cip(t, obdobia.includes(k as Obdobie), () => (obdobia = toggle(obdobia, k as Obdobie)))}{/each}</div>
		<small class="help">Bez výberu sa spieva celý rok.</small>
	</div>
	<div class="f" role="group" aria-label="Živosť">
		<span>Živosť</span>
		<div class="chips">{#each ZIVOST as t, i}{@render cip(t, zivost === i + 1, () => (zivost = i + 1))}{/each}</div>
	</div>
	<label class="f"><span>Poznámka</span><input name="poznamka" bind:value={poznamka} oninput={() => (zmenene = true)} maxlength="200" autocomplete="off" placeholder="napr. len na svadbu" /></label>
	{#if liturgicka}<input type="hidden" name="ord" value={ord} />{/if}
	<input type="hidden" name="casti" value={casti.join(',')} />
	<input type="hidden" name="adoracia" value={adoracia ? 'on' : ''} />
	<input type="hidden" name="chvaly" value={chvaly.join(',')} />
	<input type="hidden" name="obdobia" value={obdobia.join(',')} />
	<input type="hidden" name="temy" value={temy.join(',')} />
	<input type="hidden" name="zivost" value={zivost} />
	<input type="hidden" name="zaradenie" value={zmenene ? 'zmenene' : ''} />
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.zar{display:flex;flex-direction:column;gap:16px;min-width:0}
	.chips{gap:6px}
	.chip{height:36px;padding:0 12px;border-radius:10px;font:400 15px var(--text);color:var(--toner);cursor:pointer}
	.chip[aria-pressed=true]{color:var(--papier)}
	.chip b{margin-right:4px}
	.help{font-size:13.5px;color:var(--sivy)}
</style>
