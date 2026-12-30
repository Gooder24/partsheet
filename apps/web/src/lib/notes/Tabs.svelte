<script lang="ts">
	// The tune in the notation of an instrument that has its own: guitar and ukulele tabs, the heligónka's table, the
	// holes of a mouth organ. Worked out in the browser when someone picks the instrument, never on the server.
	import { onMount } from 'svelte';
	import { harmonika, heligonka, type Blow } from './buttons.ts';
	import HeliTable from './HeliTable.svelte';
	import { keyName } from './parts.ts';
	import { GUITAR, STYLES, UKULELE, arrange, type StyleId } from './strings.ts';
	import Tab, { type Bar } from './Tab.svelte';
	import { parseTune } from './tune.ts';
	import { prefs, savePrefs } from '#lib/prefs.svelte.ts';

	let { abc, part, title }: { abc: string; part: string; title: string } = $props();

	let ready = $state(false);
	onMount(() => { ready = true; });

	const tune = $derived(parseTune(abc));
	const on = $derived(part === 'gitara' ? GUITAR : part === 'ukulele' ? UKULELE : null);
	const styles = $derived(on ? STYLES.filter((s) => (s.on as readonly string[]).includes(on.id)) : []);
	const style = $derived<StyleId>((styles.find((s) => s.id === prefs.tabStyle) ?? styles.find((s) => s.id === 'vybrnkavanie') ?? STYLES[0]).id);
	const free = $derived(ready && on ? arrange(tune, on, style) : null);
	const tab = $derived(free?.capo && prefs.noCapo && on ? arrange(tune, on, style, 0) : free);
	const heli = $derived(ready && part === 'heligonka' ? heligonka(tune, prefs.twoVoices) : null);
	const harp = $derived(ready && part === 'harmonika' ? harmonika(tune) : null);

	const cell = (b: Blow) => (b.hole ? (b.draw ? '−' : '') + b.hole + "'".repeat(b.bend ?? 0) : '×');
	const bars = $derived.by((): Bar[] => {
		if (tab) return tab.bars.map((b) => ({ ...b, slots: b.slots.map(({ plucks, ...s }) => ({ ...s, cells: plucks.map((p) => ({ line: p.string, text: String(p.fret), melody: p.melody })) })) }));
		if (harp) return harp.bars.map((b) => ({ ...b, slots: b.slots.map(({ blow, ...s }) => ({ ...s, cells: blow ? [{ line: 0, text: cell(blow), melody: true }] : [] })) }));
		return [];
	});
	const made = $derived(tab ? tab.made && style !== 'melodia' : heli?.made);
	const set = (change: Partial<typeof prefs>) => { Object.assign(prefs, change); savePrefs(); };
	const times = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n < 5 ? few : many}`;
</script>

{#if on}
	<div class="how">
		<div class="seg" role="group" aria-label="Štýl hrania">
			{#each styles as s (s.id)}<button type="button" aria-pressed={s.id === style} onclick={() => set({ tabStyle: s.id })}>{s.label}</button>{/each}
		</div>
		{#if free?.capo}
			<div class="seg" role="group" aria-label="Kapodaster">
				<button type="button" aria-pressed={!prefs.noCapo} onclick={() => set({ noCapo: false })}>s kapodastrom</button>
				<button type="button" aria-pressed={prefs.noCapo} onclick={() => set({ noCapo: true })}>bez neho</button>
			</div>
		{/if}
	</div>
{:else if part === 'heligonka'}
	<div class="how">
		<div class="seg" role="group" aria-label="Štýl hrania">
			<button type="button" aria-pressed={prefs.twoVoices} onclick={() => set({ twoVoices: true })}>dvojhlas</button>
			<button type="button" aria-pressed={!prefs.twoVoices} onclick={() => set({ twoVoices: false })}>len melódia</button>
		</div>
	</div>
{/if}

{#if tab}
	<p class="say">
		{#if tab.capo}<b>Kapodaster na {tab.capo}. pražec</b>, hráš ako v {keyName(tune.key, tab.shift)}.{:else if tab.shift % 12}Posunuté do <b>{keyName(tune.key, tab.shift)}</b>, aby sa to dobre hralo.{/if}
		Čiara je struna, číslo pražec. {#if style !== 'melodia'}Hrubé čísla sú melódia.{/if}
		{#if made}Akordy sú odhadnuté z melódie.{/if}
	</p>
	<Tab {bars} names={tab.names} label="Taby, {title}" />
{:else if heli}
	<p class="say">
		Na heligónke C–F znie v <b>{heli.key}</b>, na inom ladení sú gombíky rovnaké. II a I sú rady, B basy, šípka <span class="tlak">→</span> tlak, <span class="tah">←</span> ťah.
		{#if made}Akordy sú odhadnuté z melódie.{/if}
	</p>
	<HeliTable bars={heli.bars} label="Tabuľka pre heligónku, {title}" />
{:else if harp}
	<p class="say">
		Vezmi harmoniku v <b>{harp.harp}</b>. 4 je fúknuť do 4. dierky, −4 potiahnuť.
		{#if harp.bends}Čiarka pri čísle znamená ohnúť tón o poltón nižšie, je to pri {times(harp.bends, 'note', 'notách', 'notách')}.{/if}
		{#if harp.missing}× je tón, ktorý harmonika nemá.{/if}
	</p>
	<Tab {bars} names={['']} label="Dierky pre ústnu harmoniku, {title}" />
{:else if ready}
	<p class="say">Túto melódiu {part === 'heligonka' ? 'heligónka nezahrá, má tóny, ktoré na nej nie sú' : 'tento nástroj nezahrá, má príliš veľký rozsah'}.</p>
{/if}

<style>
	.how { display: flex; flex-wrap: wrap; gap: 8px; margin: 2px 0 10px; }
	.seg button { min-height: 34px; padding: 0 12px; border: 0; background: none; border-radius: 7px; font: 400 14.5px var(--text); color: var(--toner); cursor: pointer; white-space: nowrap; }
	.seg button:hover { background: var(--stol); }
	.seg button[aria-pressed='true'] { background: var(--toner); color: var(--papier); font-weight: 700; }
	.say { font-size: 15px; color: var(--sivy); margin: 0 0 14px; }
	.say b { color: var(--toner); }
	.tlak { color: var(--akordy-tlac); font-weight: 700; }
	.tah { color: var(--tazka); font-weight: 700; }
	@media (max-width: 560px) {
		.how .seg { flex-wrap: wrap; }
		.seg button { padding: 0 9px; }
	}
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<!-- avoid-ai-design-ignore-file: CP3 — the arrows name the bellows' arrows in the table -->
