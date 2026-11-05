<script lang="ts">
	// three rising bars in the colour main used (green, amber, red), empty bars in --linka
	let { level, size = 17, label = false }: { level: 'easy' | 'normal' | 'hard' | null; size?: number; label?: boolean } = $props();
	const WORD = { easy: 'ľahká', normal: 'stredná', hard: 'ťažká' } as const;
	const n = $derived(level ? { easy: 1, normal: 2, hard: 3 }[level] : 0);
</script>

{#if level}
	<span class="diff d-{level}">
		<svg class="ic" viewBox="0 0 20 20" width={size} height={size} role="img" aria-label="obtiažnosť {WORD[level]}">
			{#each [[3, 11, 6], [8.4, 7.5, 9.5], [13.8, 4, 13]] as [x, y, h], i}
				<rect {x} y={y + 3} width="3.4" height={h} rx="1" fill={i < n ? 'currentColor' : 'var(--linka)'} />
			{/each}
		</svg>
		{#if label}{WORD[level]}{/if}
	</span>
{/if}
