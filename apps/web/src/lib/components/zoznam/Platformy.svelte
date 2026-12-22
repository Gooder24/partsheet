<script lang="ts">
	let { r }: { r: { spotify: boolean; yt: string | null } } = $props();
</script>

<span class="p sp" class:je={r.spotify}>{r.spotify ? '✓' : '—'} Spotify</span>
<span class="p yt" class:je={r.yt}>{r.yt ? '✓' : '—'} YT</span>

<style>
	.p { display: inline-flex; align-items: center; height: 23px; padding: 0 7px; border-radius: 6px; font: 700 14px/1 var(--display); border: 1px dashed var(--sivy); color: var(--sivy); white-space: nowrap; }
	.p.je { border-style: solid; background: color-mix(in srgb, var(--pc) 9%, white); border-color: color-mix(in srgb, var(--pc) 38%, white); color: var(--pc); }
	.sp { --pc: var(--spotify); }
	.yt { --pc: var(--youtube); }
</style>
