<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
	let sending = $state(false);
</script>

<svelte:head><title>Prihlásenie, {SITE.nazov}</title></svelte:head>

<Header mode="chords" />
<main class="settings">
	<h2>Prihlásenie{SITE.duchovne ? ' do Partsheetu' : ''}</h2>
	<p class="when">Meno a heslo sú tie isté ako na spevnik.mustangy.sk.</p>
	<form class="card login" method="POST" onsubmit={() => (sending = true)}>
		<label class="f"><span>Meno</span><input name="username" defaultValue={form?.username ?? ''} required autocomplete="username" autocapitalize="off" spellcheck="false" /></label>
		<label class="f"><span>Heslo</span><input name="password" type="password" required autocomplete="current-password" /></label>
		{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
		<button class="btn pri" disabled={sending}>{sending ? 'Overujem…' : 'Prihlásiť'}</button>
	</form>
	{#if SITE.duchovne}
	<!-- the parodies' login looks the same but has accounts of its own, which do not work here -->
	<p class="inde">Opravuješ paródie? Tie majú vlastné prihlásenie: <a class="lnk" href="https://parodie.dvoriste.xyz{data.back === '/kontrola' ? '/kontrola' : '/prihlasenie'}">parodie.dvoriste.xyz</a></p>
	{/if}
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
