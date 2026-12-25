<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SongEditor from '#lib/components/SongEditor.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form, params }: PageProps = $props();
	let done: HTMLButtonElement | undefined = $state();
	// Ctrl Enter: „Overené – ďalšia“, so the words are checked without leaving the keyboard
	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && done) { e.preventDefault(); done.click(); }
	};
</script>

<svelte:head><title>Kontrola: {data.song.title}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

<Header mode={params.mode} />
<main class="edit kontrola">
	<h2>Kontrola s videom</h2>
	<p class="when">
		{#if data.review}{#if data.waiting}Slová nie sú isté. {/if}Pusti video, oprav slová a akordy, ktoré nesedia, a daj Overené.{:else}Pusti video a porovnaj ho s textom.{/if}
		{#if data.at}<span class="num">{data.at} / {data.of}</span>{/if}
	</p>
	<div class="dvojica">
		<section class="klip" aria-label="Video piesne">
			{#if data.video}
				<iframe src="https://www.youtube-nocookie.com/embed/{data.video}?rel=0" title="Video: {data.song.title}"
					allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
			{:else}
				<p class="when">Pieseň nemá video na YouTube. Doplň ho v editore a ulož.</p>
			{/if}
			<p class="when">{data.song.title}{data.song.artist ? ` – ${data.song.artist}` : ''} · <a class="lnk" href="/{params.mode}/song/{data.id}?text">stránka piesne</a></p>
		</section>
		<div class="slova">
			<!-- a new editor for each song: SongEditor keeps what is typed in its own state, so the next song must not reuse it -->
			{#key data.id}
			<SongEditor song={data.song} choices={data.choices} category={data.category} sources={data.sources} error={form?.error} cancel="/{params.mode}/song/{data.id}?text" deletable={data.deletable}>
				{#snippet actions()}
					{#if data.review}
						<button class="btn" name="overene" value="on" bind:this={done}>Overené – ďalšia <kbd>Ctrl Enter</kbd></button>
					{/if}
				{/snippet}
			</SongEditor>
			{/key}
		</div>
	</div>
</main>

<style>
	.kontrola { max-width: none; }
	.dvojica { display: grid; grid-template-columns: minmax(320px, 44%) minmax(0, 1fr); gap: 24px; align-items: start; }
	.klip { position: sticky; top: 12px; z-index: 1; }
	iframe { width: 100%; aspect-ratio: 16 / 9; border: 0; border-radius: 10px; background: #000; display: block; }
	.klip .when { margin-top: 8px; }
	/* the words first and tall, the other fields under them; the preview is the video's job here */
	.slova :global(.editor) { grid-template-columns: minmax(0, 1fr); }
	.slova :global(.editor .write) { order: -2; }
	.slova :global(.editor .act) { order: -1; }
	.slova :global(.editor .look) { display: none; }
	.slova :global(.editor textarea) { min-height: calc(100vh - 260px); }
	@media (max-width: 900px) {
		.dvojica { grid-template-columns: 1fr; }
		.klip { position: static; }
		.slova :global(.editor textarea) { min-height: 300px; }
	}
</style>
