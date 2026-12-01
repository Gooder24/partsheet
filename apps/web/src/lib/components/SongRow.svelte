<script lang="ts">
	import type { SongListItem } from '#lib/server/songs.ts';
	import Difficulty from './Difficulty.svelte';
	import Tag from './Tag.svelte';
	import { INSTRUMENTS, type InstrumentName } from './Icon.ts';
	import Eye from '~icons/iconoven/eye';
	import Lock from '~icons/iconoven/lock';

	// tagHref: where a tag leads; the tags sit beside the row's link, a link cannot hold another link.
	// Each `.p-*` part can be hidden in Nastavenia (lib/listParts.ts); the title always shows.
	// song.key: in a songbook, the key the song is played in there
	let { song, href, tagHref }: { song: SongListItem & { key?: string | null }; href: string; tagHref?: (tag: string) => string } = $props();
</script>

<li class="hit">
	<a {href}>
		<div class="r1">
			<b>{song.title}</b>
			{#if song.nsfw}<span class="nsfw" title="obsah 18+">18+</span>{/if}
			{#if song.needsReview}<span class="mk bez">bez kontroly</span>{/if}
			{#if song.dark}<span class="mk">Dark</span>{/if}
			{#if song.key}<span class="key-i" title="Tónina v tomto spevníku">v {song.key}</span>{/if}
			<span class="meta-i p-views"><Eye width="17" height="17" aria-label="zobrazenia" />{song.views}</span>
		</div>
		<div class="r2">
			<span class="ac"><span class="p-artist">{song.artist ?? 'bez interpreta'}</span>{#if song.category}<span class="p-category">{song.category}</span>{/if}</span>
			<span class="ics">
				{#if song.instruments.length}
					<span class="instr p-instruments">
						{#each song.instruments as name}
							{@const x = INSTRUMENTS[name as InstrumentName]}
							{@const Icon = x?.[1]}
							{#if Icon}<Icon width="17" height="17" aria-label={x[0]} />{/if}
						{/each}
					</span>
				{/if}
				{#if song.instruments.length && song.difficulty}<span class="sep"></span>{/if}
				<span class="p-difficulty"><Difficulty level={song.difficulty} /></span>
				{#if !song.public}<span title="len pre skupinu"><Lock width="17" height="17" aria-label="len pre skupinu" /></span>{/if}
			</span>
		</div>
		{#if song.line}
			<p class="hl">{#each song.line as s}{#if s.hit}<mark>{s.t}</mark>{:else}{s.t}{/if}{/each}</p>
		{/if}
	</a>
	{#if song.tags.length}
		<p class="tgs p-tags">{#each song.tags as t}<Tag name={t.name} color={t.color} href={tagHref?.(t.name)} />{/each}</p>
	{/if}
</li>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
