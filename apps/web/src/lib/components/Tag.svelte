<script lang="ts">
	// a tag carries the colour of its group; without a group it is grey
	let { name, color = null }: { name: string; color?: string | null } = $props();
</script>

<span class="tg" style:--tg={color}>{name}</span>
