<script lang="ts">
	import '#lib/ds/pisma/pisma.css';
	import '#lib/ds/partsheet.css';
	import '#lib/ds/app.css';
	import favicon from '#lib/assets/favicon.svg';
	import dvoriste from '#lib/assets/favicon-dvoriste.svg';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { loadPrefs } from '#lib/prefs.svelte.ts';
	import { startOffline } from '#lib/offline.svelte.ts';
	import { applyHide } from '#lib/listParts.ts';
	import ZiskXp from '#lib/components/ZiskXp.svelte';
	import type { LayoutProps } from './$types';
	import { SITE, web } from '#lib/web.ts';

	let { children }: LayoutProps = $props();
	// a plátno is an app of its own on a tablet's home screen, with its own manifest (routes/platno/[kod])
	const platno = $derived(page.route.id === '/platno/[kod]');
	onMount(() => {
		// the letters no Slovak song needs (Cyrillic, rare signs): the browser has to know their files, but not before the page
		import('#lib/ds/pisma/ine.css').catch(() => {});
		loadPrefs();
		startOffline();
		applyHide();
	});
</script>

<svelte:window onpageshow={applyHide} />

<svelte:head>
	<link rel="icon" href={web === 'parodie' ? dvoriste : favicon} />
	<link rel="apple-touch-icon" href="/icon-180.png" />
	{#if !platno}
		<link rel="manifest" href={SITE.manifest} />
		<meta name="theme-color" content="#E8ECEC" />
		<meta name="apple-mobile-web-app-title" content={SITE.nazov} />
	{/if}
</svelte:head>

<div class="ps">{@render children()}<ZiskXp /></div>
