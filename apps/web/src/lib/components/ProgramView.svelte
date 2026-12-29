<script lang="ts">
	import KdePatri from './KdePatri.svelte';
	import type { Kam } from '#lib/spolocenstva.ts';
	import '#lib/ds/program.css';
	import { denSlavenia, FARBY, kedyJe } from '#lib/program/den.ts';
	import { suhrn, TYPY, type Den, type Polozka, type Typ } from '#lib/program/typy.ts';
	import Slova from './Slova.svelte';

	// a saved programme on its page: every place in its order, a song opens with the keys of this programme
	let { program, editable, kam = null }: { program: { id: number; name: string; typ: Typ; den: Den; cas?: string; predvecer?: true; polozky: Polozka[]; owner: string | null }; editable: boolean; kam?: Kam } = $props();
	const piesne = $derived(program.polozky.some((x) => x.druh === 'piesen'));
	const premietat = $derived(piesne || program.polozky.some((x) => x.druh === 'jks' || x.druh === 'modlitba' || x.druh === 'slovo' || x.druh === 'vlastny'));
</script>

<div class="denh">
	<i class="farba" style:--lit={FARBY[program.den.farba] ?? '#FFFFFF'} title={program.den.farba}></i>
	<div>
		<h1 class="page">{program.name}</h1>
		<p class="when">{[!program.name.startsWith(TYPY[program.typ]) && TYPY[program.typ], kedyJe(denSlavenia({ den: program.den.d, predvecer: program.predvecer }), program.cas), program.name !== program.den.nazov && program.den.nazov, suhrn(program.polozky, program.typ), program.owner && `spravuje ${program.owner}`].filter(Boolean).join(' · ')}</p>
	</div>
</div>
<KdePatri {kam} />
{#if editable || premietat}
	<p class="print">
		{#if editable}<a class="btn sm" href="/manager/{program.id}/program">Upraviť program</a>{/if}
		{#if premietat}
			<a class="btn sm" href="/manager/{program.id}/tlac?mod=lyrics">Texty na tlač</a>
			<a class="btn sm" href="/manager/{program.id}/tlac?mod=chords">Akordy na tlač</a>
			<a class="btn sm" href="/premietanie?spevnik={program.id}">Premietať{kam?.miesto ? `: ${kam.miesto.meno}` : ''}</a>
		{/if}
	</p>
{/if}
<ol class="sheet prg hotovy">
	{#each program.polozky as x (x.miesto)}
		<li class="rd {x.druh}" class:slaby={['modlitba', 'slovo', 'vlastny', 'text', 'ticho'].includes(x.druh)}>
			<span class="kde">{x.nazov}</span>
			<div class="co">
				<div class="tit">
					{#if x.druh === 'piesen'}<a href="/lyrics/song/{x.id}?spevnik={program.id}"><b>{x.t}</b></a>{:else}<b>{x.t || (x.druh === 'vlastny' ? 'Vlastný text' : '')}</b>{/if}{#if x.a}{' '}<span class="aut">{x.a}</span>{/if}{#if x.naKontrolu}{' '}<span class="mk bez">bez kontroly</span>{/if}
				</div>
				{#if x.modlitba || x.telo || x.text}<Slova {x} />{/if}
			</div>
			<span class="ton">{#if x.k}<span class="key-i" title={x.pk && x.pk !== x.k ? `zapísaná v ${x.pk}` : 'tónina piesne'}>{x.k}</span>{/if}</span>
		</li>
	{/each}
</ol>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
