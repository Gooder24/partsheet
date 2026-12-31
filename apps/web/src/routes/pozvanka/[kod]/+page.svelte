<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Pozvánka: {data.meno}, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<main class="edit spol">
	<h1 class="page">{data.meno}</h1>
	<p class="when">{data.popis || 'Pozvánka do spoločenstva'}</p>
	<p>Ako člen budeš meniť jeho spevníky, omše a chvály a vidieť, kto v ňom je.</p>
	{#if page.data.user}
		<form method="POST" class="odist"><button class="btn pri">Pridať sa ako {page.data.user.name}</button></form>
	{:else}
		<p class="odist"><a class="btn pri" href="/prihlasenie?spat={encodeURIComponent(page.url.pathname)}">Prihlásiť a pridať sa</a></p>
		{#if SITE.ucty}<p class="note">Platí aj účet zo spevnik.mustangy.sk. Žiadny nemáš? <a class="lnk" href="/prihlasenie/novy?spat={encodeURIComponent(page.url.pathname)}">Založiť účet</a></p>
		{:else}<p class="note">Meno a heslo sú tie isté ako na spevnik.mustangy.sk.</p>{/if}
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
