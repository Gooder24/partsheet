<script lang="ts">
	// The side column of Spevníky, the same on each of its pages. teraz: the page it stands on, none on a page under
	// one of them; kniha: the open songbook with the number of its songs, which gets a row of its own.
	import type { Snippet } from 'svelte';
	import { SITE } from '#lib/web.ts';

	let { teraz, kniha, children }: { teraz?: '/manager' | '/spolocenstva' | '/premietanie'; kniha?: { meno: string; piesni: number }; children?: Snippet } = $props();
	const ODKAZY = [['/manager', 'Prehľad'], ['/spolocenstva', 'Spoločenstvá a miesta'], ['/premietanie', 'Premietanie']] as const;
</script>

<aside class="lists">
	<h2>Spevníky</h2>
	{#if SITE.kto}<p class="when">{SITE.kto}</p>{/if}
	<ul class="list flat">
		{#each ODKAZY as [href, meno], i (href)}
			{#if href === teraz}<li aria-current="page"><span class="t">{meno}</span><span class="c"></span></li>
			{:else}<li><a class="t" {href}>{meno}</a><span class="c"></span></li>{/if}
			{#if !i && kniha}<li aria-current="page"><span class="t">{kniha.meno}</span><span class="c">{kniha.piesni}</span></li>{/if}
		{/each}
	</ul>
	{@render children?.()}
</aside>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
