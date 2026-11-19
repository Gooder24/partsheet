<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { isChordLine } from '@partsheet/engine';

	type Song = { title: string; artist: string | null; content: string; needsReview: boolean };
	let { song, error = null, cancel }: { song: Song; error?: string | null; cancel: string } = $props();

	// what is typed, kept when the server sends the form back with an error
	let title = $state(untrack(() => song.title));
	let artist = $state(untrack(() => song.artist ?? ''));
	let content = $state(untrack(() => song.content));
	let needsReview = $state(untrack(() => song.needsReview));
	let saving = $state(false);
	let form: HTMLFormElement;
	const lines = $derived(content.replace(/\r\n?/g, '\n').split('\n'));

	// Ctrl+S or Cmd+S saves, as in any editor
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); }
	};
</script>

<svelte:window {onkeydown} />

<form class="editor" method="POST" bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
	<div class="fields">
		<label class="f"><span>Názov</span><input name="title" bind:value={title} required maxlength="200" autocomplete="off" /></label>
		<label class="f"><span>Interpret</span><input name="artist" bind:value={artist} maxlength="200" placeholder="bez interpreta" autocomplete="off" /></label>
		<label class="tick"><input type="checkbox" name="needsReview" bind:checked={needsReview} /> Na kontrolu (ešte nie je dokončená)</label>
	</div>
	<div class="write">
		<label class="f"><span>Text s akordmi</span>
			<textarea name="content" bind:value={content} required spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" rows="24"></textarea>
		</label>
		<p class="when">Akordy píš do riadku nad slovo, na ktoré patria. Riadok len s akordmi Partsheet sám zafarbí. Refrén ®:, opakovanie /: … :/.</p>
	</div>
	<section class="look" aria-label="Náhľad">
		<span class="f"><span>Náhľad</span></span>
		<pre>{#each lines as line}{#if isChordLine(line)}<b>{line}</b>{:else}{line}{/if}{'\n'}{/each}</pre>
	</section>
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	<div class="act">
		<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'} <kbd>Ctrl S</kbd></button>
		<a class="btn" href={cancel}>Zrušiť</a>
	</div>
</form>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
