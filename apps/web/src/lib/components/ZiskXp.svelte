<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { nacitajZisk, zisk } from '#lib/zisk.svelte.ts';

	afterNavigate(nacitajZisk);
</script>

<!-- the region is always there, so a screen reader says what appears in it -->
<div class="zisk" aria-live="polite">
	{#each zisk.teraz as z}<p><b>+{z.body} XP</b> · {z.popis}</p>{/each}
</div>

<style>
	.zisk { position: fixed; left: 50%; bottom: calc(20px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 30; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
	p { background: var(--toner); color: var(--papier); border-radius: 10px; padding: 11px 16px; font-size: 15.5px; white-space: nowrap; }
	b { font: 800 18px/1 var(--display); }
</style>
