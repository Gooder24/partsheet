<script lang="ts">
	import type { SongListItem } from '#lib/server/songs.ts';
	import Difficulty from './Difficulty.svelte';
	import Tag from './Tag.svelte';
	import { INSTRUMENTS, type InstrumentName } from './Icon.ts';
	import Eye from '~icons/iconoven/eye';
	import Lock from '~icons/iconoven/lock';

	// tagHref: where a tag leads; the tags sit beside the row's link, a link cannot hold another link
	let { song, href, tagHref }: { song: SongListItem; href: string; tagHref?: (tag: string) => string } = $props();
</script>

<li class="hit">
	<a {href}>
		<div class="r1">
			<b>{song.title}</b>
			{#if song.nsfw}<span class="nsfw" title="obsah 18+">18+</span>{/if}
			{#if song.needsReview}<span class="mk">na kontrolu</span>{/if}
			<span class="meta-i"><Eye width="17" height="17" aria-label="zobrazenia" />{song.views}</span>
		</div>
		<div class="r2">
			<span>{song.artist ?? 'bez interpreta'}{song.category ? `, ${song.category}` : ''}</span>
			<span class="ics">
				<span class="instr">
					{#each song.instruments as name}
						{@const x = INSTRUMENTS[name as InstrumentName]}
						{@const Icon = x?.[1]}
						{#if Icon}<Icon width="17" height="17" aria-label={x[0]} />{/if}
					{/each}
				</span>
				{#if song.instruments.length && song.difficulty}<span class="sep"></span>{/if}
				<Difficulty level={song.difficulty} />
				{#if !song.public}<span title="len pre skupinu"><Lock width="17" height="17" aria-label="len pre skupinu" /></span>{/if}
			</span>
		</div>
		{#if song.line}
			<p class="hl">{#each song.line as s}{#if s.hit}<mark>{s.t}</mark>{:else}{s.t}{/if}{/each}</p>
		{/if}
	</a>
	{#if song.tags.length}
		<p class="tgs">{#each song.tags as t}<Tag name={t.name} color={t.color} href={tagHref?.(t.name)} />{/each}</p>
	{/if}
</li>
