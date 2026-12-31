<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { form }: PageProps = $props();
	let sending = $state(false);
	let vidno = $state(false);
</script>

<svelte:head><title>Nový účet, {SITE.nazov}</title></svelte:head>

<Header mode="chords" />
<main class="settings">
	<h2>Nový účet</h2>
	<p class="when">S účtom pridávaš piesne: z textu, fotky, súboru, odkazu alebo nahrávky. Tie svoje potom môžeš upravovať.</p>
	<form class="card login" method="POST" onsubmit={() => (sending = true)}>
		<label class="f"><span>Meno</span><input name="username" defaultValue={form?.username ?? ''} required minlength="2" maxlength="40" autocomplete="username" spellcheck="false" aria-describedby="meno-h" /></label>
		<p class="help" id="meno-h">Uvidia ho ostatní pri piesňach, ktoré pridáš.</p>
		<label class="f"><span>Heslo</span><input name="password" type={vidno ? 'text' : 'password'} required minlength="8" maxlength="200" autocomplete="new-password" autocapitalize="off" spellcheck="false" aria-describedby="heslo-h" /></label>
		<label class="chk"><input type="checkbox" bind:checked={vidno} /><span>Ukázať heslo</span></label>
		<p class="help" id="heslo-h">Aspoň 8 znakov. Zapamätaj si ho, zabudnuté zmení len správca.</p>
		{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
		<button class="btn pri" disabled={sending}>{sending ? 'Zakladám…' : 'Založiť účet'}</button>
	</form>
	<p class="inde">Už účet máš, aj zo spevnik.mustangy.sk? <a class="lnk" href="/prihlasenie{page.url.search}">Prihlásiť</a></p>
</main>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.help{margin:-6px 0 0;font-size:14px;line-height:1.35;color:var(--sivy)}
	.chk{display:flex;align-items:center;gap:10px;min-height:44px;font-size:15px;cursor:pointer}
	.chk input{width:20px;height:20px;accent-color:var(--toner)}
</style>
