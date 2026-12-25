<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import { SITE } from '#lib/web.ts';
</script>

<svelte:head><title>Kontrola s videom, {SITE.nazov}</title></svelte:head>

<Header mode="chords" />
<main class="edit">
	<h2>Kontrola s videom</h2>
	<p>Nič nečaká na kontrolu. Pieseň sem príde, keď má video na YouTube a je na kontrolu alebo má tag „overiť s nahrávkou“.</p>
</main>
