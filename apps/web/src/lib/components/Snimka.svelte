<script lang="ts">
	import type { Step } from '#lib/slides.ts';

	// the lines of a slide on a plátno: what the people say stands out of what is only read to them, and a decade of the
	// rosary has its ten beads under the words. The size and the shadow are the plátno's.
	let { step }: { step: Step } = $props();
	const roly = $derived(!!step.lud && step.lud.length < step.lines.length);
</script>

{#each step.lines as l, i}{@const lud = step.lud?.includes(i)}<p class:lud class:iny={roly && !lud}>{l}</p>{/each}{#if step.pocet}
	<div class="zrnka" role="img" aria-label="{step.pocet[0]}. Zdravas z {step.pocet[1]}">{#each { length: step.pocet[1] } as _, i}<i class:bolo={i < step.pocet[0]}></i>{/each}</div>
{/if}

<style>
	p{white-space:nowrap}
	.lud{color:var(--texty)}
	.iny{color:#C9CED2;font-weight:400}
	.zrnka{display:flex;gap:.42em;margin-top:.7em}
	.zrnka i{width:.34em;height:.34em;border-radius:50%;box-shadow:inset 0 0 0 .05em #C9CED2}
	.zrnka i.bolo{background:var(--texty);box-shadow:none}
</style>
