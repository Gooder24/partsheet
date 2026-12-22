<script lang="ts">
	import '@fontsource/atkinson-hyperlegible-next/400.css';
	import '@fontsource/atkinson-hyperlegible-next/700.css';
	import '@fontsource/atkinson-hyperlegible-mono/400.css';
	import '@fontsource/atkinson-hyperlegible-mono/700.css';
	import '@fontsource/sofia-sans-condensed/700.css';
	import '@fontsource/sofia-sans-condensed/800.css';
	import '@fontsource/sofia-sans-extra-condensed/800.css';
	import '#lib/ds/partsheet.css';
	import '#lib/ds/app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { loadPrefs } from '#lib/prefs.svelte.ts';
	import { startOffline } from '#lib/offline.svelte.ts';
	import { applyHide } from '#lib/listParts.ts';
	import ZiskXp from '#lib/components/ZiskXp.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	// a plátno is an app of its own on a tablet's home screen, with its own manifest (routes/platno/[kod])
	const platno = $derived(page.route.id === '/platno/[kod]');
	onMount(() => {
		loadPrefs();
		startOffline();
		applyHide();
	});
</script>

<svelte:window onpageshow={applyHide} />

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="apple-touch-icon" href="/icon-180.png" />
	{#if !platno}
		<link rel="manifest" href="/manifest.webmanifest" />
		<meta name="theme-color" content="#E8ECEC" />
		<meta name="apple-mobile-web-app-title" content="Partsheet" />
	{/if}
</svelte:head>

<div class="ps">{@render children()}<ZiskXp /></div>
