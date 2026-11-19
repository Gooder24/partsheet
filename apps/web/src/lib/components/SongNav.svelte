<script lang="ts">
	import type { Neighbours } from '#lib/songList.ts';
	import ArrowLeft from '~icons/iconoven/arrow-left';
	import ArrowRight from '~icons/iconoven/arrow-right';

	// The opt-in bar at the top of a song: two halves of the screen width, so a thumb hits them without aiming.
	let { around, href }: { around: Neighbours; href: (id: number) => string } = $props();
</script>

<nav class="songnav" aria-label="Piesne v zozname">
	{#if around.prev}
		<a class="go prev" href={href(around.prev.id)} rel="prev">
			<ArrowLeft width="22" height="22" aria-hidden="true" />
			<span><b>Predošlá</b><small>{around.prev.title}</small></span>
		</a>
	{:else}
		<span class="go prev" aria-disabled="true"><ArrowLeft width="22" height="22" aria-hidden="true" /><span><b>Predošlá</b><small>začiatok zoznamu</small></span></span>
	{/if}
	<span class="pos num" title={around.q ? `hľadanie „${around.q}“` : 'knižnica'}>{around.index + 1}/{around.total}</span>
	{#if around.next}
		<a class="go next" href={href(around.next.id)} rel="next">
			<span><b>Ďalšia</b><small>{around.next.title}</small></span>
			<ArrowRight width="22" height="22" aria-hidden="true" />
		</a>
	{:else}
		<span class="go next" aria-disabled="true"><span><b>Ďalšia</b><small>koniec zoznamu</small></span><ArrowRight width="22" height="22" aria-hidden="true" /></span>
	{/if}
</nav>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
