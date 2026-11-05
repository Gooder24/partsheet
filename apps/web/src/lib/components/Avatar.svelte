<script lang="ts">
	// photos come with accounts in E1; until then the first letter on --linka
	let { name, size = 28 }: { name: string; size?: number } = $props();
</script>

<span class="av" style="width:{size}px;height:{size}px;font-size:{Math.round(size * 0.5)}px" aria-hidden="true">{name[0]?.toUpperCase()}</span>
