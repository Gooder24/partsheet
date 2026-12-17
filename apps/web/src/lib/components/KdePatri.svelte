<script lang="ts">
	// Whose a songbook is and where it is sung, as links; nothing for an old one nobody placed yet.
	import { PRENOSNY, type Kam } from '#lib/spolocenstva.ts';
	let { kam }: { kam: Kam } = $props();
</script>

{#if kam}<p class="patri"><a class="lnk" href="/spolocenstva/{kam.spolocenstvo.id}">{kam.spolocenstvo.meno}</a>, {#if kam.miesto}<a class="lnk" href="/miesta/{kam.miesto.id}">{kam.miesto.meno}</a>{:else}{PRENOSNY}{/if}</p>{/if}

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.patri{font-size:15px;margin:0 0 14px}
</style>
