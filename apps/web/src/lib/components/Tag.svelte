<script lang="ts">
	// a tag carries the colour of its group; without a group it is grey. With href it opens the songs that carry it.
	let { name, color = null, href }: { name: string; color?: string | null; href?: string } = $props();
</script>

{#if href}<a class="tg" style:--tg={color} {href} title="Piesne s tagom {name}">{name}</a>{:else}<span class="tg" style:--tg={color}>{name}</span>{/if}
