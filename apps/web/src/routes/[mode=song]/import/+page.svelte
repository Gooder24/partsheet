<script lang="ts">
	import Header from '#lib/components/Header.svelte';
	import type { ImportEvent } from '#lib/server/import/run.ts';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();

	const TABS = [['text', 'Text'], ['file', 'Súbor'], ['link', 'Odkaz']] as const;
	let mode = $state<(typeof TABS)[number][0]>('text');
	let running = $state(false);
	let now = $state('');
	let log = $state<ImportEvent[]>([]);
	const saved = $derived(log.filter((e) => e.status === 'saved'));

	async function start(ev: SubmitEvent) {
		ev.preventDefault();
		const form = ev.currentTarget as HTMLFormElement;
		running = true;
		log = [];
		now = 'Posielam…';
		try {
			const res = await fetch(`/${params.mode}/import/beh`, { method: 'POST', body: new FormData(form) });
			if (!res.ok || !res.body) throw new Error(res.status === 413 ? 'Súbor je priveľký.' : `HTTP ${res.status}`);
			const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
			let buf = '';
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				buf += value;
				const parts = buf.split('\n\n');
				buf = parts.pop() ?? '';
				for (const p of parts) {
					if (!p.startsWith('data: ')) continue;
					const e = JSON.parse(p.slice(6)) as ImportEvent;
					if (e.status === 'progress') now = e.label;
					else log.push(e);
				}
			}
		} catch (e) {
			log.push({ status: 'error', error: `Spojenie sa prerušilo (${e instanceof Error ? e.message : String(e)}). Čo sa stihlo, je uložené.` });
		}
		now = '';
		running = false;
	}
</script>

<svelte:head><title>Importovať piesne, Partsheet</title></svelte:head>

<Header mode={params.mode} />
<main class="edit import">
	<h2>Importovať piesne</h2>
	<p class="when">Z textu, súboru, odkazu alebo nahrávky. Každá pieseň sa uloží na kontrolu: pozri ju v editore a až potom ju zverejni.</p>
	<form onsubmit={start}>
		<div class="seg tabs" role="tablist" aria-label="Odkiaľ">
			{#each TABS as [m, word]}
				<button type="button" role="tab" aria-selected={mode === m} onclick={() => (mode = m)}>{word}</button>
			{/each}
		</div>
		<input type="hidden" name="mode" value={mode} />
		{#if mode === 'text'}
			<label class="f"><span>Text piesní</span>
				<textarea name="text" required spellcheck="false" wrap="off" rows="18" placeholder={'# Názov\nInterpret\nC        G\nText piesne…\n---\n# Ďalšia pieseň'}></textarea>
			</label>
			<p class="help">Viac piesní oddeľ riadkom <code>---</code> alebo ich vlož za sebou s názvom na začiatku. Akordy môžu byť nad textom aj v ňom, napríklad <code>[C]slovo</code>.</p>
		{:else if mode === 'file'}
			<label class="f"><span>Súbor</span><input type="file" name="file" required accept=".txt,.md,.cho,.chopro,.pdf,audio/*,video/mp4,video/webm" /></label>
			<p class="help">Text piesní (.txt) alebo nahrávka (mp3, m4a, ogg, wav, hlasová správa). Nahrávku spracuje služba na asuse, trvá to niekoľko minút.</p>
		{:else}
			<label class="f"><span>Odkazy, každý na nový riadok</span>
				<textarea name="urls" required spellcheck="false" wrap="off" rows="6" inputmode="url" placeholder="https://www.4334.sk/…"></textarea>
			</label>
			<p class="help">Stránky s akordmi (4334.sk, proscholy.cz, mladeznicky.cz, brnkni.cz, pisnicky-akordy.cz) aj nahrávky (YouTube, Chordify). Supermusic ukáže pieseň len prehliadaču: odtiaľ ju skopíruj do Textu.</p>
		{/if}
		<div class="ticks">
			<label class="chk"><input type="checkbox" name="private" /><span>Súkromné<small>uvidíš ich len ty</small></span></label>
			<label class="chk"><input type="checkbox" name="youtube" checked /><span>Nájsť video<small>na YouTube</small></span></label>
		</div>
		<div class="act">
			<button class="btn pri" disabled={running}>{running ? 'Importujem…' : 'Importovať'}</button>
			<a class="btn" href="/{params.mode}">Späť</a>
		</div>
	</form>
	{#if running || log.length}
		<section class="run" aria-live="polite" aria-label="Priebeh">
			{#if now}<p class="now">{now}</p>{/if}
			<ul>
				{#each log as e}
					{#if e.status === 'saved'}<li class="ok">Uložená na kontrolu: <a href="/{params.mode}/song/{e.id}">{e.title}</a>{#if e.artist}{` – ${e.artist}`}{/if}</li>
					{:else if e.status === 'duplicate'}<li>Už je v spevníku: <a href="/{params.mode}/song/{e.id}">{e.title}</a></li>
					{:else if e.status === 'error'}<li class="err">{e.error}</li>
					{:else if e.status === 'info'}<li>{e.label}</li>
					{:else if e.status === 'complete'}<li class="end">Hotovo, uložené piesne: {e.saved}.</li>{/if}
				{/each}
			</ul>
			{#if !running && saved.length}<p class="help">Otvor každú pieseň, oprav, čo treba, a v editore jej nastav Viditeľnosť na Verejná.</p>{/if}
		</section>
	{/if}
</main>
