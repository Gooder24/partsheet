<script lang="ts">
	import '#lib/ds/inde.css';
	// The slides of one song, as text on the left and as the screens they make on the right, in the order they are
	// sung. Ctrl+S or Ctrl+Enter saves.
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Header from '#lib/components/Header.svelte';
	import { parseSlides, stepsOf } from '#lib/slides.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form, params }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	let text = $state(form ? form.text : data.text);
	const parsed = $derived(parseSlides(text));
	const steps = $derived(stepsOf(parsed));
	const changed = $derived(text.trim() !== data.text.trim());
	// the plátno sets one size for the whole song, by its longest line and its fullest slide: so does the preview
	const longest = $derived(Math.max(1, ...steps.flatMap((s) => s.lines.map((l) => [...l].length))));
	const most = $derived(Math.max(1, ...steps.map((s) => s.lines.length)));
	let saveForm = $state<HTMLFormElement>();
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) { e.preventDefault(); saveForm?.requestSubmit(); }
	};
	const day = (d: string) => d.slice(0, 10).split('-').map(Number).reverse().join('. ');
</script>

<svelte:head><title>Slajdy: {data.title}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

<Header mode={params.mode} />
<div class="edit slajdy-edit">
	<h2>Slajdy: {data.title}</h2>
	<p class="when">
		{data.artist ?? 'bez interpreta'}.
		{#if data.saved}Naposledy ich upravil {data.saved.by}, {day(data.saved.at)}.{:else}Toto je návrh z textu piesne, ešte ho nikto neupravil.{/if}
	</p>
	<div class="dve">
		<form method="POST" action="?/uloz" bind:this={saveForm} class="zapis"
			use:enhance={({ action }) => async ({ result, update }) => {
				await update();
				// Vrátiť návrh: the editor shows the draft that holds now, whatever was typed into it
				if (action.search === '?/navrh' && result.type === 'redirect') text = data.text;
			}}>
			{#if page.url.searchParams.has('spat')}<input type="hidden" name="spat" value={data.back} />{/if}
			<label class="f"><span>Zápis</span>
				<textarea name="text" bind:value={text} rows="26" spellcheck="false" autocapitalize="off"></textarea>
			</label>
			<ul class="help">
				<li><code>[1]</code>, <code>[R]</code>, <code>[B]</code> začína sekciu. Meno je ľubovoľné, bez medzier.</li>
				<li>Prázdny riadok v sekcii je ďalší slajd. Riadok zápisu je riadok na plátne.</li>
				<li>Sekcia bez slov, napríklad <code>[Medzihra] 4 takty</code>, ukáže len pozadie. Čo je za menom, vidí ten, kto premieta.</li>
				<li><code>Poradie: 1 R 2 R B R×2</code> hovorí, ako sa spieva, aj s opakovaním. Bez neho idú sekcie tak, ako sú napísané.</li>
			</ul>
			{#each parsed.problems as p}<p class="err" role="alert">{p}</p>{/each}
			{#if form?.error && text === form.text}<p class="err" role="alert">{form.error}</p>{/if}
			<div class="act">
				<button class="btn pri">Uložiť slajdy{#if changed}<span class="mk">neuložené</span>{/if}</button>
				<a class="btn" href={data.back}>Zrušiť</a>
				{#if data.saved}<button class="btn navrh" formaction="?/navrh" formnovalidate onclick={(e) => { if (!confirm('Vrátiť návrh z textu piesne? Ručné úpravy slajdov sa zahodia.')) e.preventDefault(); }}>Vrátiť návrh</button>{/if}
			</div>
		</form>
		<section class="nahlad" aria-label="Náhľad slajdov">
			<p class="f"><span>Na plátne, v poradí</span></p>
			<ol style="--naj:{longest};--riadky:{most}">
				{#each steps as s, i (i)}
					<li>
						<span class="lab"><b>{s.label}</b>{#if s.of > 1}<span class="num">{s.part}/{s.of}</span>{/if}</span>
						<div class="obr" class:bez={!s.lines.length}>
							{#if s.lines.length}{#each s.lines as l}<p>{l}</p>{/each}{:else}<p>bez slov{s.note ? `, ${s.note}` : ''}</p>{/if}
						</div>
					</li>
				{:else}
					<li class="note">Zatiaľ nie je čo premietať.</li>
				{/each}
			</ol>
		</section>
	</div>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.slajdy-edit{max-width:1300px}
	.dve{display:grid;grid-template-columns:minmax(320px,520px) minmax(0,1fr);gap:24px;align-items:start}
	.zapis{display:flex;flex-direction:column;gap:12px}
	.zapis textarea{font:400 16px/1.5 var(--mono);white-space:pre;overflow-x:auto;resize:vertical;min-height:420px}
	.help{list-style:none;display:flex;flex-direction:column;gap:5px;font-size:14px;color:var(--sivy);line-height:1.4}
	.help code{font:400 13.5px var(--mono);color:var(--toner)}
	.act{display:flex;flex-wrap:wrap;gap:10px;position:sticky;bottom:0;background:var(--stol);border-top:1px solid var(--linka);padding:12px 0}
	.act .navrh{margin-left:auto}
	.act .mk{border:1.5px dashed #5A6168;border-radius:7px;padding:2px 7px;font-size:13px;font-weight:400}
	.nahlad ol{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin-top:6px}
	.nahlad li{display:flex;flex-direction:column;gap:4px}
	.nahlad .lab{display:flex;align-items:baseline;gap:8px}
	.nahlad .lab b{font:800 24px/1 var(--cisla)}
	.nahlad .lab .num{font-size:14px;color:var(--sivy)}
	/* a small 16:9 screen with the words as large as the real one sets them: the cap, the longest line (a letter of
	   this face is about .56 of its size wide) and the fullest slide */
	.obr{aspect-ratio:16/9;background:#000;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
		container-type:inline-size;overflow:hidden}
	.obr p{font:700 min(6.4cqw, calc(90cqw / (var(--naj) * .56)), calc(38.7cqw / var(--riadky)))/1.22 var(--text);white-space:nowrap}
	.obr.bez{background:repeating-linear-gradient(135deg,#15181C 0 10px,#23282D 10px 20px)}
	.obr.bez p{font-weight:400;font-size:4.2cqw;color:#C9CED2}
	@media (max-width:900px){.dve{grid-template-columns:1fr}}
</style>
