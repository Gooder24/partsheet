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
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div class="ps">{@render children()}</div>
