<script lang="ts">
	// Noty: the song's tune for the instrument picked above it (variant A of the Noty design: every part as a chip with
	// its word). The chords above the staff stay the ones Akordy has, whichever part is shown.
	import Staff from '#lib/notes/Staff.svelte';
	import Tabs from '#lib/notes/Tabs.svelte';
	import { PARTS, keyName, partOf, type Notes, type PartId } from '#lib/notes/parts.ts';
	import { PART_ICONS } from '#lib/notes/partIcons.ts';
	import { partAbc } from '#lib/notes/transpose.ts';
	import { tempoOf } from '#lib/notes/edit.ts';
	import { tempoBand } from '#lib/notes/tempo.ts';
	import { prefs, savePrefs } from '#lib/prefs.svelte.ts';
	import Pencil from '~icons/iconoven/pencil';

	let { notes, title, myPart, editHref }: { title: string; notes: Notes; myPart: PartId; editHref: string | null } = $props();

	const part = $derived(partOf(prefs.part ?? myPart));
	const shown = $derived(partAbc(notes.abc, part.written, part.clef));
	const key = $derived(/^K:\s*(\S+)/m.exec(notes.abc)?.[1] ?? 'C');
	const INTERVAL: Record<number, string> = { 2: 'o celý tón vyššie', 7: 'o kvintu vyššie', 9: 'o veľkú sextu vyššie', [-12]: 'o oktávu nižšie, v basovom kľúči' };
	const tempo = $derived(tempoOf(notes.abc));
	const bars = $derived((notes.abc.match(/\|/g) ?? []).length);
	const pick = (id: string) => { prefs.part = id; savePrefs(); };
	// on a phone the chips are one row that scrolls sideways: the picked one is brought into it
	let row = $state<HTMLDivElement>();
	$effect(() => {
		void part.id;
		const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
		if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - row.offsetLeft - 18);
	});
	// "2026-11-22 12:30:00" as "22. 11. 2026"
	const day = (d: string) => d.slice(0, 10).split('-').map(Number).reverse().join('. ');
</script>

<div class="parts" role="group" aria-label="Part pre nástroj" bind:this={row}>
	{#each PARTS as p (p.id)}
		{@const Icon = PART_ICONS[p.id]}
		<button type="button" class="chip part" aria-pressed={p.id === part.id} onclick={() => pick(p.id)}>
			<Icon width="19" height="19" aria-hidden="true" />{p.label}{#if 'tuning' in p}<small>{p.tuning}</small>{/if}
		</button>
	{/each}
</div>
<p class="say">
	Pieseň znie v <b>{keyName(key)}</b>{#if tempo}, tempo <a class="lnk" href="/notes?tempo={tempoBand(tempo).id}">{tempoBand(tempo).label}</a> ({tempo} úderov za minútu){/if}.
	{#if part.own}{:else if part.written}
		{part.label[0].toUpperCase() + part.label.slice(1)}{part.tuning ? ` ${part.tuning}` : ''} má part v <b>{keyName(key, part.written)}</b>, {INTERVAL[part.written] ?? ''}.
		Akordy nad osnovou ostávajú ako v Akordoch.
	{:else}
		Part pre {part.label} je v tej istej tónine.
	{/if}
</p>
{#if part.own}<Tabs abc={notes.abc} part={part.id} {title} />{:else}<Staff abc={shown} label="Noty, part pre {part.label}" />{/if}
<div class="foot">
	<span class="when">{notes.source}, {bars} taktov, upravil {notes.by} {day(notes.at)}.</span>
	{#if editHref}<a class="btn sm" href={editHref}><Pencil width="17" height="17" aria-hidden="true" />Upraviť noty</a>{/if}
</div>

<style>
	.parts { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 10px; }
	.chip.part { height: 40px; padding: 0 13px 0 10px; border-radius: 10px; display: inline-flex; align-items: center; gap: 7px;
		font: 400 15.5px var(--text); color: var(--toner); cursor: pointer; }
	.chip.part :global(svg) { color: var(--sivy); }
	.chip.part small { color: var(--sivy); font-size: 13px; }
	.chip.part[aria-pressed='true'] { color: var(--papier); }
	.chip.part[aria-pressed='true'] :global(svg), .chip.part[aria-pressed='true'] small { color: var(--papier); }
	.say { font-size: 15px; color: var(--sivy); margin: 0 0 14px; }
	.say b { color: var(--toner); }
	.foot { display: flex; gap: 10px; align-items: center; justify-content: space-between; border-top: 1px solid var(--linka); margin-top: 18px; padding-top: 14px; }
	@media (max-width: 900px) {
		/* one row that scrolls sideways, scrolled to the picked part; room above and below for the focus ring */
		.parts { flex-wrap: nowrap; overflow-x: auto; margin: -2px -18px 4px; padding: 6px 18px; scrollbar-width: none; }
		.chip.part { flex: none; }
	}
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
