<script lang="ts">
	import { datum, FARBY, klucDna, najdiDen } from '#lib/program/den.ts';
	import type { Den } from '#lib/program/typy.ts';

	// a day by its date, by "nedeľa" or "zajtra", or by the name of its feast. `text`: what the field says while nobody
	// types in it; vybral: another day was chosen; dalej: Enter once the day is there
	let { id, zoznam, label, text, dni, dnes, help = '', placeholder = '', vybral, dalej, vstup = $bindable() }: {
		id: string; zoznam: string; label: string; text: string; dni: Den[]; dnes: string; help?: string; placeholder?: string; vybral: (x: Den) => void; dalej?: () => void; vstup?: HTMLInputElement } = $props();
	let pise = $state<string | null>(null);
	let nai = $state(0);
	const otvorene = $derived(pise !== null);
	const najdene = $derived(pise !== null ? najdiDen(pise, dni, dnes) : { dni: [] });
	const zavri = () => { pise = null; if (vstup) vstup.value = text; };
	const vezmi = (x: Den) => { pise = null; vybral(x); if (vstup) vstup.value = text; };
	// leaving the field takes the day it offers, so the text in it never says another day than the programme
	const hotovo = () => { if (otvorene) { const x = najdene.dni[nai]; if (x && pise?.trim()) vezmi(x); else zavri(); } };
	function klaves(e: KeyboardEvent) {
		const n = najdene.dni.length;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!otvorene) { pise = text; nai = 0; }
			else if (n) nai = (nai + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (otvorene && !n) return;
			hotovo();
			dalej?.();
		} else if (e.key === 'Escape' && otvorene) { e.stopPropagation(); zavri(); }
	}
</script>

<div class="f vdni" onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hotovo(); }}>
	<label for={id}>{label}</label>
	<input {id} bind:this={vstup} value={text} {placeholder} autocomplete="off" role="combobox" aria-expanded={otvorene} aria-controls={zoznam} aria-activedescendant={otvorene && najdene.dni.length ? `${zoznam}-${nai}` : undefined}
		onfocus={(e) => e.currentTarget.select()} oninput={(e) => { pise = e.currentTarget.value; nai = 0; }} onkeydown={klaves} />
	{#if pise?.trim()}
		<ul class="dni" id={zoznam} role="listbox" aria-label="Dni">
			{#each najdene.dni as x, i (klucDna(x))}
				<!-- svelte-ignore a11y_click_events_have_key_events (the field listens) -->
				<li role="option" id="{zoznam}-{i}" aria-selected={i === nai} onmousedown={(e) => e.preventDefault()} onclick={() => vezmi(x)}>
					<i class="farba" style:--lit={FARBY[x.farba] ?? '#FFFFFF'}></i><span>{x.nazov}</span><em>{datum(x.d)}</em>
				</li>
			{:else}
				<li class="nie">{najdene.mimo ? `${datum(najdene.mimo)}: program sa pripravuje najviac na rok dopredu a dva mesiace dozadu.` : 'Taký deň nepoznám. Skús dátum, napr. 20. 12.'}</li>
			{/each}
		</ul>
	{/if}
	{#if help}<span class="help">{help}</span>{/if}
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
