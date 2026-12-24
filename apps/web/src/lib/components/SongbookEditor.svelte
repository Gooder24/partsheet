<script lang="ts" module>
	// from: the places (0, 1, …) of the saved chapters this one holds, so the server knows where their hidden songs go;
	// hidden: how many songs of other categories it has, which Partsheet does not show
	export type EditedSongbook = { name: string; description: string; chapters: { name: string; songs: number[]; from?: number[]; hidden?: number }[] };
	export type Known = Record<number, { title: string; artist: string | null }>;
	export const NEW_SONGBOOK: EditedSongbook = { name: '', description: '', chapters: [{ name: '', songs: [] }] };
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import KdeAKto from './KdeAKto.svelte';
	import { fold, termsOf } from '#lib/search.ts';
	import type { Vyber } from '#lib/spolocenstva.ts';

	// known: title and artist of the songs already in the songbook; the rest come with the search index.
	// action: the form action that saves, when the page has more than one
	// hidden: songs of the songbook that Partsheet does not have (other categories of the old site); they stay in it
	// kde: whose the songbook is and where it is sung (KdeAKto); bez: an old one that may stay without a community
	let { book, known, error = null, cancel, action, hidden = 0, kde, bez = false }: { book: EditedSongbook; known: Known; error?: string | null; cancel: string; action?: string; hidden?: number; kde: Vyber; bez?: boolean } = $props();

	const start = untrack(() => book);
	let name = $state(start.name);
	let description = $state(start.description);
	// each song row gets a key of its own, so a song twice in the songbook is two rows
	let next = 0;
	const row = (id: number) => ({ key: next++, id });
	let chapters = $state(start.chapters.map((c) => ({ key: next++, name: c.name, songs: c.songs.map(row), from: [...(c.from ?? [])], hidden: c.hidden ?? 0 })));
	// the chapter a found song goes to, by its key, so it stays the same chapter when others move
	let into = $state(untrack(() => chapters.at(-1)!.key));
	let q = $state('');
	let saving = $state(false);
	let form: HTMLFormElement;

	type Found = { id: number; title: string; artist: string | null; hay: string; words: string[]; lyrics: string };
	// raw: a search reads every song at every key, and nothing changes one
	let index = $state.raw<Found[] | null>(null);
	let indexFailed = $state(false);
	let titles = $state.raw<Known>(untrack(() => known));
	onMount(async () => {
		try {
			const res = await fetch('/search.json');
			if (!res.ok) throw new Error(String(res.status));
			const data: { songs: { id: number; title: string; artist: string | null; lyrics: string }[] } = await res.json();
			index = data.songs.map((s) => {
				const hay = fold(`${s.title} ${s.artist ?? ''}`);
				return { id: s.id, title: s.title, artist: s.artist, hay, words: termsOf(hay), lyrics: fold(s.lyrics) };
			});
			titles = { ...Object.fromEntries(data.songs.map(({ id, title, artist }) => [id, { title, artist }])), ...known };
		} catch {
			indexFailed = true;
		}
	});

	const inBook = $derived(new Set(chapters.flatMap((c) => c.songs.map((s) => s.id))));
	// each song once, as the songbook's page and Prehľad count it
	const count = $derived(inBook.size);
	// a title that starts with the words first, then words that start in the title or artist, then anywhere in them,
	// then the songs that have the words only in the lyrics; the index comes most opened first
	const found = $derived.by(() => {
		const terms = termsOf(q);
		if (!terms.length || !index) return [];
		const typed = terms.join(' ');
		const rank = (s: Found) => {
			if (!terms.every((t) => s.hay.includes(t))) return terms.every((t) => s.hay.includes(t) || s.lyrics.includes(t)) ? 3 : -1;
			if (s.hay.startsWith(typed)) return 0;
			return terms.every((t) => s.words.some((w) => w.startsWith(t))) ? 1 : 2;
		};
		return index.map((s) => ({ s, r: rank(s) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r).slice(0, 12).map((x) => x.s);
	});

	const add = (id: number) => {
		const c = chapters.find((x) => x.key === into) ?? chapters.at(-1)!;
		c.songs.push(row(id));
	};
	const addChapter = () => {
		chapters.push({ key: next++, name: '', songs: [], from: [], hidden: 0 });
		into = chapters.at(-1)!.key;
	};
	// its songs stay: at the end of the chapter above, or at the start of the one below for the first chapter
	const removeChapter = (ci: number) => {
		const [c] = chapters.splice(ci, 1);
		const to = chapters[Math.max(ci - 1, 0)];
		if (ci > 0) to.songs.push(...c.songs);
		else to.songs.unshift(...c.songs);
		to.from.push(...c.from);
		to.hidden += c.hidden;
		if (into === c.key) into = chapters[Math.max(ci - 1, 0)].key;
	};
	const moveChapter = (ci: number, by: -1 | 1) => {
		const to = ci + by;
		if (to < 0 || to >= chapters.length) return;
		const [c] = chapters.splice(ci, 1);
		chapters.splice(to, 0, c);
	};
	// one step up or down; past the chapter's edge it goes to the end of the chapter above or the start of the one below
	const move = (ci: number, si: number, by: -1 | 1) => {
		const songs = chapters[ci].songs;
		const [s] = songs.splice(si, 1);
		if (si + by >= 0 && si + by <= songs.length) songs.splice(si + by, 0, s);
		else if (by < 0 && ci > 0) chapters[ci - 1].songs.push(s);
		else if (by > 0 && ci < chapters.length - 1) chapters[ci + 1].songs.unshift(s);
		else songs.splice(si, 0, s);
	};
	const canMove = (ci: number, si: number, by: -1 | 1) => (by < 0 ? ci > 0 || si > 0 : ci < chapters.length - 1 || si < chapters[ci].songs.length - 1);
	const payload = $derived(JSON.stringify(chapters.map((c) => ({ name: c.name, songs: c.songs.map((s) => s.id), from: c.from }))));
	const label = (id: number) => titles[id] ? `${titles[id].title}${titles[id].artist ? ` – ${titles[id].artist}` : ''}` : `pieseň ${id}`;
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');

	// Enter in a text field does not send the form half done; Uložiť and Ctrl S do
	const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); }
	};
</script>

<svelte:window {onkeydown} />

<form class="editor book-editor" method="POST" {action} bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
	<div class="fields">
		<label class="f"><span>Názov</span><input name="name" bind:value={name} required maxlength="120" autocomplete="off" onkeydown={noEnter} /></label>
		<label class="f"><span>Popis</span><input name="description" bind:value={description} maxlength="500" autocomplete="off" onkeydown={noEnter} placeholder="na čo spevník je, napríklad Polnočná 2026" /></label>
		<KdeAKto {kde} {bez} />
		<div class="f find">
			<label for="book-find">Pridať pieseň</label>
			<input id="book-find" type="search" bind:value={q} autocomplete="off" placeholder="názov, interpret alebo slová z textu"
				onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) add(found[0].id); } }} />
			{#if chapters.length > 1}
				<label class="into">do kapitoly
					<select bind:value={into}>
						{#each chapters as c, ci (c.key)}<option value={c.key}>{c.name || `${ci + 1}. kapitola`}</option>{/each}
					</select>
				</label>
			{/if}
			{#if indexFailed}
				<p class="help">Piesne sa nenačítali. Skontroluj pripojenie a otvor stránku znova.</p>
			{:else if !index && q}
				<p class="help">Načítavam piesne…</p>
			{:else if q && !found.length}
				<p class="help">Takú pieseň nemáme.</p>
			{/if}
			{#if found.length}
				<ul class="found" aria-label="Nájdené piesne">
					{#each found as s (s.id)}
						<li>
							<span><b>{s.title}</b> <small>{s.artist ?? 'bez interpreta'}</small>{#if inBook.has(s.id)}{' '}<em>už je v spevníku</em>{/if}</span>
							<button type="button" class="btn sm" onclick={() => add(s.id)} aria-label="Pridať {s.title}">Pridať</button>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="help">Enter pridá prvú nájdenú.</p>
		</div>
	</div>

	<section class="chapters" aria-label="Piesne spevníka">
		<p class="f"><span>Piesne <small class="num">{count} {n(count)}</small></span></p>
		{#if hidden}<p class="help">Piesne z iných kategórií starej stránky ({hidden}) v spevníku ostanú, Partsheet ich len neukazuje.</p>{/if}
		{#each chapters as c, ci (c.key)}
			<div class="chapter">
				<div class="ch-head">
					<input bind:value={c.name} maxlength="120" autocomplete="off" onkeydown={noEnter} aria-label="Názov {ci + 1}. kapitoly"
						placeholder={chapters.length > 1 ? `${ci + 1}. kapitola bez názvu` : 'Kapitola (nepovinné)'} />
					{#if chapters.length > 1}
						<button type="button" class="btn sm" disabled={ci === 0} onclick={() => moveChapter(ci, -1)} aria-label="Kapitolu vyššie">↑</button>
						<button type="button" class="btn sm" disabled={ci === chapters.length - 1} onclick={() => moveChapter(ci, 1)} aria-label="Kapitolu nižšie">↓</button>
						<button type="button" class="btn sm" onclick={() => removeChapter(ci)}
							aria-label="Zrušiť kapitolu {c.name || ci + 1}{c.songs.length ? (ci ? ', piesne prejdú do kapitoly nad ňou' : ', piesne prejdú do kapitoly pod ňou') : ''}">Zrušiť kapitolu</button>
					{/if}
				</div>
				{#if c.songs.length}
					<ol class="rows">
						{#each c.songs as s, si (s.key)}
							<li>
								<span class="t">{label(s.id)}</span>
								<button type="button" class="btn sm" disabled={!canMove(ci, si, -1)} onclick={() => move(ci, si, -1)} aria-label="{label(s.id)} vyššie">↑</button>
								<button type="button" class="btn sm" disabled={!canMove(ci, si, 1)} onclick={() => move(ci, si, 1)} aria-label="{label(s.id)} nižšie">↓</button>
								<button type="button" class="btn sm" onclick={() => c.songs.splice(si, 1)} aria-label="Odobrať {label(s.id)}">Odobrať</button>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="empty">{c.hidden ? `Len piesne z iných kategórií (${c.hidden}), Partsheet ich neukazuje.` : 'Zatiaľ bez piesní. Nájdi ich v poli Pridať pieseň.'}</p>
				{/if}
			</div>
		{/each}
		<p><button type="button" class="btn sm" onclick={addChapter}>Pridať kapitolu</button></p>
	</section>

	<input type="hidden" name="chapters" value={payload} />
	<div class="act">
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'} <kbd>Ctrl S</kbd></button>
		<a class="btn" href={cancel}>Zrušiť</a>
	</div>
</form>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
