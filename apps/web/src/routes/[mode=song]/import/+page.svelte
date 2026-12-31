<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import { untrack } from 'svelte';
	import { CHECKED, type ImportSite, PASTE_ONLY, SITES } from '#lib/importSites.ts';
	import { MAX_PHOTOS, shrinkPhoto } from '#lib/photo.ts';
	import type { ImportEvent } from '#lib/server/import/run.ts';
	import YouTube from '~icons/simple-icons/youtube';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, params }: PageProps = $props();

	// each site's own icon, named by its id; YouTube's comes from Simple Icons
	const icons = import.meta.glob<string>('../../../lib/assets/import/*.webp', { eager: true, import: 'default', query: '?url' });
	const icon = (id: string) => icons[`../../../lib/assets/import/${id}.webp`];
	const checked = CHECKED.split('-').reverse().map(Number).join('. ');

	const TABS = [['text', 'Text'], ['photo', 'Fotka'], ['file', 'Súbor'], ['link', 'Odkaz']] as const;
	// from a row of /zoznam: its video in Odkaz, or its title and artist to write the words under in Text
	let mode = $state<(typeof TABS)[number][0]>(untrack(() => (data.odkaz ? 'link' : 'text')));
	const text = $derived(data.zoznam && !data.odkaz ? `# ${data.zoznam.title}\nInterpret: ${data.zoznam.artist}\n\n` : '');
	let running = $state(false);
	let now = $state('');
	let log = $state<ImportEvent[]>([]);
	const about = (s: ImportSite) => s.gets.join(', ') + (s.note ? ` (${s.note})` : '');
	const saved = $derived(log.filter((e) => e.status === 'saved' || e.status === 'updated'));

	async function start(ev: SubmitEvent) {
		ev.preventDefault();
		const form = ev.currentTarget as HTMLFormElement;
		running = true;
		log = [];
		now = 'Posielam…';
		try {
			const body = new FormData(form);
			const photos = body.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
			if (photos.length) {
				body.delete('photos');
				for (const [i, f] of photos.entries()) {
					now = `Pripravujem fotky (${i + 1}/${photos.length})…`;
					body.append('photos', await shrinkPhoto(f));
				}
				now = 'Posielam fotky…';
			}
			const res = await fetch(`/${params.mode}/import/beh`, { method: 'POST', body });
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

{#snippet site(s: { id: string; name: string; url: string }, about: string)}
	<li>
		{#if s.id === 'youtube'}<YouTube class="yt" aria-hidden="true" />{:else}<img src={icon(s.id)} alt="" width="32" height="32" />{/if}
		<div><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a><small>{about}</small></div>
	</li>
{/snippet}

<svelte:head><title>Importovať piesne, {SITE.nazov}</title></svelte:head>

<Header mode={params.mode} />
<main class="edit import">
	<h2>Importovať piesne</h2>
	<p class="when">Z textu, fotky spevníka, súboru, odkazu alebo nahrávky. Každá pieseň sa uloží na kontrolu: pozri ju v editore a až potom ju zverejni.</p>
	{#if data.zoznam}
		<p class="when">Zo zoznamu: <b>{data.zoznam.title}</b>{data.zoznam.artist ? ` – ${data.zoznam.artist}` : ''}. <a class="lnk" href="/zoznam?p={encodeURIComponent(data.zoznam.key)}">Späť na zoznam</a></p>
		{#if data.zoznam.piesen}<p class="help">V spevníku už je: <a class="lnk" href="/{params.mode}/song/{data.zoznam.piesen}">otvoriť pieseň</a>.</p>
		{:else if data.zoznam.skryta}<p class="help">Túto pieseň už niekto do spevníka pridal ako súkromnú a pripravuje ju. Nemusíš ju pridávať znova.</p>{/if}
	{/if}
	<form onsubmit={start}>
		{#if data.zoznam}<input type="hidden" name="zoznam" value={data.zoznam.key} />{/if}
		<div class="seg tabs" role="tablist" aria-label="Odkiaľ">
			{#each TABS as [m, word]}
				<button type="button" role="tab" aria-selected={mode === m} onclick={() => (mode = m)}>{word}</button>
			{/each}
		</div>
		<input type="hidden" name="mode" value={mode} />
		{#if mode === 'text'}
			<label class="f"><span>Text piesní</span>
				<textarea name="text" required spellcheck="false" wrap="off" rows="18" placeholder={'# Názov\nInterpret\nTagy: radostná, chvály\nC        G\nText piesne…\n---\n# Ďalšia pieseň'} defaultValue={text}></textarea>
			</label>
			<p class="help">Viac piesní oddeľ riadkom <code>---</code> alebo ich vlož za sebou s názvom na začiatku. Akordy môžu byť nad textom aj v ňom, napríklad <code>[C]slovo</code>.
				Pod názvom môže byť <code>Tagy:</code> (len tie, ktoré {SITE.nazov} má), <code>Interpret:</code>, <code>YouTube:</code> s odkazom
				a noty v zápise ABC od riadku <code>X:</code> po prázdny riadok; noty sa uložia, len keď sedia všetky takty.
				Pieseň, ktorá v spevníku je bez akordov, dostane akordy z importu.</p>
		{:else if mode === 'photo'}
			<label class="f"><span>Fotky spevníka</span><input type="file" name="photos" required multiple accept="image/jpeg,image/png,image/webp" /></label>
			<label class="f"><span>Interpret (nepovinné)</span><input name="artist" autocomplete="off" placeholder="napríklad Kapucíni & Stanley" /></label>
			<p class="help">Jedna fotka môže mať jednu stranu aj celú dvojstranu, naraz najviac {MAX_PHOTOS} fotiek v poradí strán. Prepíšu sa slová aj akordy nad nimi,
				refrén a capo. Interpreta vyplň, keď ho spevník pri piesňach neuvádza: podľa neho sa nájde video. Noty sa z fotky nečítajú.</p>
		{:else if mode === 'file'}
			<label class="f"><span>Súbor</span><input type="file" name="file" required accept=".txt,.md,.cho,.chopro,.pdf,audio/*,video/mp4,video/webm" /></label>
			<p class="help">Text piesní (.txt) alebo nahrávka (mp3, m4a, ogg, wav, hlasová správa). Nahrávku spracuje služba na asuse, trvá to niekoľko minút.</p>
		{:else}
			<label class="f"><span>Odkazy, každý na nový riadok</span>
				<textarea name="urls" required spellcheck="false" wrap="off" rows="6" inputmode="url" placeholder="https://songs.worshipleaderapp.com/#songinfo?song_id=…" defaultValue={data.odkaz ?? ''}></textarea>
			</label>
		{/if}
		<div class="imp-meta">
			<label class="f"><span>Kategória</span>
				<select name="category">
					{#each data.categories as c}<option value={c} selected={c === data.defaultCategory}>{c}</option>{/each}
				</select>
			</label>
			{#if !data.novy}<label class="f"><span>Zdroj (nepovinné)</span>
				<input name="source" autocomplete="off" placeholder="napr. Godzone spevník, Kapucíni a Stanley" />
			</label>{/if}
		</div>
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
					{:else if e.status === 'updated'}<li class="ok">Doplnené akordy, na kontrolu: <a href="/{params.mode}/song/{e.id}">{e.title}</a></li>
					{:else if e.status === 'source'}<li class="ok">Pridaný zdroj ({e.source}): <a href="/{params.mode}/song/{e.id}">{e.title}</a></li>
					{:else if e.status === 'duplicate'}<li>Už je v spevníku: <a href="/{params.mode}/song/{e.id}">{e.title}</a></li>
					{:else if e.status === 'error'}<li class="err">{e.error}</li>
					{:else if e.status === 'info'}<li>{e.label}</li>
					{:else if e.status === 'complete'}<li class="end">Hotovo, uložené piesne: {e.saved}.</li>{/if}
				{/each}
			</ul>
			{#if !running && saved.length}<p class="help">Otvor každú pieseň, oprav, čo treba, a v editore jej nastav Viditeľnosť na Verejná.</p>{/if}
		</section>
	{/if}
	{#if mode === 'link'}
		<section class="sites" aria-label="Odkiaľ vie {SITE.nazov} prečítať pieseň">
			<h3>Overené stránky a čo z piesne prečítajú</h3>
			<ul>{#each SITES as s (s.id)}{@render site(s, about(s))}{/each}</ul>
			<p class="help">Overené {checked} na skutočných piesňach. Odkaz musí viesť na jednu pieseň.{data.novy ? '' : ' Inú stránku môžeš skúsiť, výsledok si potom skontroluj.'}</p>
			<h3>Odtiaľto pieseň skopíruj do Textu</h3>
			<ul>{#each PASTE_ONLY as s (s.id)}{@render site(s, 'pieseň ukáže len prehliadaču')}{/each}</ul>
		</section>
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
