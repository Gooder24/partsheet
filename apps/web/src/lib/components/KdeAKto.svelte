<script lang="ts">
	// Whose the songbook is and where it is sung, in the editor of a songbook and of a programme. Both can be made on
	// the spot. form: the id of the form that saves it, when this stands outside of it (ProgramEditor).
	// miestoPrve: the place comes first, a Mass starts with its church
	import { untrack } from 'svelte';
	import { DRUHY, type Druh, type Vyber } from '#lib/spolocenstva.ts';

	let { kde, form, bez = false, miestoPrve = false }: { kde: Vyber; form?: string; bez?: boolean; miestoPrve?: boolean } = $props();
	const NOVE = 'nove';
	let sp = $state<number | '' | typeof NOVE>(untrack(() => kde.spolocenstvo ?? (bez ? '' : kde.spolocenstva.length === 1 ? kde.spolocenstva[0].id : kde.spolocenstva.length ? '' : NOVE)));
	let m = $state<number | '' | typeof NOVE>(untrack(() => kde.miesto ?? ''));
	let noveSp = $state('');
	let noveM = $state('');
	let druh = $state<Druh>('kostol');
	const kam = $derived(JSON.stringify({
		spolocenstvo: sp === NOVE ? { meno: noveSp } : sp === '' ? null : sp,
		miesto: m === NOVE ? { meno: noveM, druh } : m === '' ? null : m
	}));
	const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };
</script>

{#snippet kto()}
	<label class="f"><span>Spoločenstvo</span>
		<select bind:value={sp}>
			{#if bez}<option value="">bez spoločenstva</option>{:else if sp === ''}<option value="" disabled>Vyber spoločenstvo</option>{/if}
			{#each kde.spolocenstva as s (s.id)}<option value={s.id}>{s.meno}</option>{/each}
			<option value={NOVE}>Nové spoločenstvo…</option>
		</select>
	</label>
	{#if sp === NOVE}
		<label class="f"><span>Meno nového spoločenstva</span><input bind:value={noveSp} maxlength="80" autocomplete="off" onkeydown={noEnter} placeholder="napríklad Zbor OATA" /></label>
	{/if}
{/snippet}
{#snippet miesto()}
	<label class="f"><span>Miesto</span>
		<select bind:value={m} disabled={sp === '' && bez}>
			<option value="">bez miesta, prenosný</option>
			{#each kde.miesta as x (x.id)}<option value={x.id}>{x.meno}</option>{/each}
			<option value={NOVE}>Nové miesto…</option>
		</select>
	</label>
	{#if m === NOVE}
		<label class="f"><span>Meno nového miesta</span><input bind:value={noveM} maxlength="80" autocomplete="off" onkeydown={noEnter} placeholder="napríklad Kostol sv. Barbory, Žilina" /></label>
		<label class="f"><span>Čo to je</span>
			<select bind:value={druh}>{#each Object.entries(DRUHY) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select>
		</label>
	{/if}
{/snippet}

<div class="kde">
	{#if miestoPrve}{@render miesto()}{@render kto()}{:else}{@render kto()}{@render miesto()}{/if}
	<input type="hidden" name="kam" value={kam} {form} />
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.kde{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:14px 16px}
</style>
