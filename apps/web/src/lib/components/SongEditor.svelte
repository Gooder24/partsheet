<script lang="ts" module>
	import type { Zaradenie } from '#lib/program/typy.ts';
	export type EditedSong = {
		title: string; artist: string | null; content: string; visibility: Visibility;
		difficulty: 'easy' | 'normal' | 'hard' | null; instruments: string[]; tags: string[]; youtube: string | null; nsfw: boolean; capo: number;
		/** where it fits, on a site of Christian songs instead of tags */
		zaradenie?: Zaradenie | null;
	};
	// the old site's three: seen by everyone, seen but not finished yet, seen only by whoever added it (and an admin)
	export type Visibility = 'public' | 'review' | 'private';
	export const NEW_SONG: EditedSong = { title: '', artist: null, content: '', visibility: 'public', difficulty: null, instruments: [], tags: [], youtube: null, nsfw: false, capo: 0 };
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { isChordLine, isRoleLine } from '@partsheet/engine';
	import { PRACOVNE } from '#lib/kontrola.ts';
	import { SITE } from '#lib/web.ts';
	import ZaradeniePolia, { NEZARADENA } from '#lib/components/ZaradeniePolia.svelte';
	import Difficulty from '#lib/components/Difficulty.svelte';
	import { INSTRUMENTS, type InstrumentName } from '#lib/components/Icon.ts';
	import type { BookSource } from '#lib/server/songSources.ts';

	type Choices = { instruments: string[]; tags: { name: string; color: string | null }[]; categories?: string[] };
	// `actions`: more buttons next to Uložiť, inside the form (kontrola's „Overené – ďalšia“); `deletable`: the song was
	// made in Partsheet, so its page offers „Vymazať pieseň“ (the form's action gets vymazat=on)
	let { song, choices, category = 'Duchovné', sources = [], error = null, cancel, actions, deletable = false }:
		{ song: EditedSong; choices: Choices; category?: string | null; sources?: BookSource[]; error?: string | null; cancel: string; actions?: Snippet; deletable?: boolean } = $props();

	// what is typed, kept when the server sends the form back with an error
	const start = untrack(() => song);
	let title = $state(start.title);
	let noArtist = $state(!start.artist);
	let artist = $state(start.artist ?? '');
	let pickedCategory = $state(untrack(() => category) ?? 'Duchovné');
	let content = $state(start.content);
	let visibility = $state(start.visibility);
	let difficulty = $state(start.difficulty);
	let instruments = $state([...start.instruments]);
	let tags = $state(SITE.duchovne ? start.tags.filter((t) => PRACOVNE.includes(t)) : [...start.tags]);
	let youtube = $state(start.youtube ?? '');
	let nsfw = $state(start.nsfw);
	let capo = $state(start.capo);
	let tagText = $state('');
	let saving = $state(false);
	let form: HTMLFormElement;
	const lines = $derived(content.replace(/\r\n?/g, '\n').split('\n'));
	const colorOf = (t: string) => choices.tags.find((x) => x.name === t)?.color ?? null;
	const free = $derived(choices.tags.filter((t) => !tags.includes(t.name)));

	const LEVELS = [['easy', 'ľahká'], ['normal', 'stredná'], ['hard', 'ťažká']] as const;
	const SEEN = [['public', 'Verejná', 'vidí ju každý'], ['review', 'Bez kontroly', 'vidí ju každý, ešte ju nikto neskontroloval'],
		['private', 'Súkromná', 'vidíš ju len ty a správca']] as const;
	const seenAt = $derived(SEEN.findIndex(([v]) => v === visibility));
	// a radio group: Tab reaches the picked stop (or the first), ← → ↑ ↓ pick the one next to it
	const arrows = <T,>(values: readonly T[], at: number, set: (v: T) => void) => (e: KeyboardEvent) => {
		const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
		if (!by) return;
		e.preventDefault();
		const i = ((at < 0 ? (by > 0 ? -1 : 0) : at) + by + values.length) % values.length;
		set(values[i]);
		((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role=radio]')[i])?.focus();
	};
	const levelAt = $derived(LEVELS.findIndex(([l]) => l === difficulty));
	const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
	// a tag is picked from the ones that exist: typed and Enter, or chosen from the list the field offers
	const addTag = () => {
		const name = tagText.trim().toLowerCase();
		if (choices.tags.some((t) => t.name === name) && !tags.includes(name)) tags = [...tags, name];
		tagText = '';
	};

	// Ctrl+S or Cmd+S saves, as in any editor
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); }
	};
</script>

<svelte:window {onkeydown} />

<form class="editor" method="POST" bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
	<div class="fields">
		<label class="f"><span>Názov</span><input name="title" bind:value={title} required maxlength="200" autocomplete="off" /></label>
		<div class="f">
			<span class="row">Interpret <label class="tick sm"><input type="checkbox" bind:checked={noArtist} /> bez interpreta</label></span>
			{#if noArtist}
				<input disabled value="" placeholder="ľudová, koleda alebo neznámy autor" aria-label="Interpret" />
			{:else}
				<input name="artist" bind:value={artist} maxlength="200" autocomplete="off" aria-label="Interpret" />
			{/if}
		</div>
		{#if !SITE.duchovne || (choices.categories?.length ?? 0) > 1}
		<label class="f">
			<span>Kategória</span>
			{#if choices.categories?.length}
				<select name="category" bind:value={pickedCategory}>
					{#each choices.categories as c}<option value={c}>{c}</option>{/each}
				</select>
			{:else}
				<input name="category" bind:value={pickedCategory} readonly />
			{/if}
		</label>
		{/if}
		<div class="f">
			<span>Obtiažnosť</span>
			<div class="seg dseg" role="radiogroup" aria-label="Obtiažnosť" tabindex="-1"
				onkeydown={arrows(LEVELS.map(([l]) => l), levelAt, (l) => (difficulty = l))}>
				{#each LEVELS as [level, word], i}
					<button type="button" role="radio" aria-checked={difficulty === level} tabindex={i === Math.max(levelAt, 0) ? 0 : -1} class="d-{level}"
						onclick={() => (difficulty = difficulty === level ? null : level)}><Difficulty {level} />{word}</button>
				{/each}
			</div>
			{#if difficulty}<input type="hidden" name="difficulty" value={difficulty} />{/if}
		</div>
		<div class="f">
			<span>Nástroje</span>
			<div class="chips">
				{#each choices.instruments as name}
					{@const known = INSTRUMENTS[name as InstrumentName]}
					{@const Icon = known?.[1]}
					<button type="button" class="chip instr" aria-pressed={instruments.includes(name)} onclick={() => (instruments = toggle(instruments, name))}>
						{#if Icon}<Icon width="18" height="18" aria-hidden="true" />{/if}{known?.[0] ?? name}
					</button>
				{/each}
			</div>
			{#each instruments as name}<input type="hidden" name="instruments" value={name} />{/each}
		</div>
		{#if SITE.duchovne}
			<ZaradeniePolia zaradenie={song.zaradenie ?? NEZARADENA} />
			{#if !song.zaradenie}<small class="help">Keď nič nevyberieš, pieseň zaradí počítač podľa textu.</small>{/if}
		{/if}
		{#if !SITE.duchovne || tags.length}
		<div class="f">
			<span>Tagy</span>
			<div class="tagbox">
				{#each tags as t}
					<button type="button" class="tg" style:--tg={colorOf(t)} onclick={() => (tags = tags.filter((x) => x !== t))} aria-label="Odobrať tag {t}">{t} ×</button>
					<input type="hidden" name="tags" value={t} />
				{/each}
				{#if !SITE.duchovne}<input list="song-tags" bind:value={tagText} placeholder="pridaj tag" aria-label="Pridaj tag" autocomplete="off"
					onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onchange={addTag} />{/if}
				<datalist id="song-tags">{#each free as t}<option value={t.name}></option>{/each}</datalist>
			</div>
		</div>
		{/if}
		<label class="f"><span>YouTube</span><input name="youtube" bind:value={youtube} maxlength="300" placeholder="youtube.com/watch?v=…" autocomplete="off" inputmode="url" /></label>
		<div class="f">
			<span>Viditeľnosť</span>
			<div class="seg vis" role="radiogroup" aria-label="Viditeľnosť" style:--at={seenAt} tabindex="-1"
				onkeydown={arrows(SEEN.map(([v]) => v), seenAt, (v) => (visibility = v))}>
				<i aria-hidden="true"></i>
				{#each SEEN as [v, word], i}
					<button type="button" role="radio" aria-checked={visibility === v} tabindex={i === seenAt ? 0 : -1} onclick={() => (visibility = v)}>{word}</button>
				{/each}
			</div>
			<input type="hidden" name="visibility" value={visibility} />
			<small class="help">{SEEN[seenAt][2]}</small>
		</div>
		<div class="ticks">
			<label class="chk"><input type="checkbox" name="nsfw" bind:checked={nsfw} /><span>Obsah 18+<small>čierna značka</small></span></label>
		</div>
	</div>
	<div class="write">
		<div class="f">
			<span class="row">Text s akordmi
				<span class="capo" role="group" aria-label="Capo">Capo
					<button type="button" class="btn sm" onclick={() => (capo = Math.max(0, capo - 1))} aria-label="Capo o pražec nižšie">−</button>
					<b class="num">{capo}</b>
					<button type="button" class="btn sm" onclick={() => (capo = Math.min(11, capo + 1))} aria-label="Capo o pražec vyššie">+</button>
				</span>
			</span>
			<input type="hidden" name="capo" value={capo} />
			<textarea name="content" bind:value={content} required spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" rows="24" aria-label="Text s akordmi"></textarea>
		</div>
		<p class="when">Akordy píš do riadku nad slovo, na ktoré patria, v slovenskej notácii: H je anglické B, B je B♭. Refrén ®:, opakovanie /: … :/.</p>
		{#each sources as src}
			<details class="src-ref">
				<summary>Zdroj z knihy: {src.source}{#if src.capo} (capo {src.capo}){/if}</summary>
				<p class="src-meta">
					{#if src.artist}Interpret v knihe: {src.artist}. {/if}
					<button type="button" class="btn sm" onclick={() => { content = src.content; capo = src.capo; }}>Prevziať text a akordy zo zdroja</button>
				</p>
				<pre>{#each src.content.split('\n') as line}{#if isChordLine(line)}<b>{line}</b>{:else}{line}{/if}{'\n'}{/each}</pre>
			</details>
		{/each}
	</div>
	<section class="look" aria-label="Náhľad">
		<span class="f"><span>Náhľad</span></span>
		<pre>{#each lines as line, i}{#if isChordLine(line)}<b>{line}</b>{:else if isRoleLine(line, lines[i - 1])}<strong class="role">{line}</strong>{:else}{line}{/if}{'\n'}{/each}</pre>
	</section>
	<div class="act">
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'} <kbd>Ctrl S</kbd></button>
		{@render actions?.()}
		<a class="btn" href={cancel}>Zrušiť</a>
		{#if deletable}
			<button class="btn del" name="vymazat" value="on" disabled={saving}
				onclick={(e) => { if (!confirm(`Vymazať pieseň ${song.title}? Vráti sa len zo zálohy.`)) e.preventDefault(); }}>Vymazať pieseň</button>
		{/if}
	</div>
</form>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
