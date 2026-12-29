<script lang="ts">
	// where the words on a plátno are from, so people find them in their own Bible: small, at the bottom right, clear of
	// the words and of the light that says there is no signal
	let { zdroj }: { zdroj?: string } = $props();
</script>

{#if zdroj}<p class="zdroj">{zdroj}</p>{/if}

<style>
	.zdroj{position:absolute;right:max(3vw,3vh);bottom:1.6vh;max-width:70vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 max(3.4vh,13px)/1.2 var(--text);color:#E3E6E8;text-shadow:var(--tien,0 .06em 0 rgba(0,0,0,.6),0 0 .5em rgba(0,0,0,.7))}
</style>
