<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Page from '../../[mode=song]/song/[id=id]/+page.svelte';
	// never drawn: naming it is what makes the browser fetch its code
	const props = {} as ComponentProps<typeof Page>;
</script>

{#if false}<Page {...props} />{/if}
