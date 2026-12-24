<script lang="ts">
	// Draws an ABC tune with abcjs (MIT), loaded only in the browser. The staff fills the width it gets and wraps bars to
	// it, as a printed part does. With onpick a click on a note gives its characters in the text, for the notes editor.
	import { onMount } from 'svelte';
	import type { Range } from './edit.ts';
	// a file of its own with its name, so the service worker can leave it until a song has notes
	import abcjsFile from 'abcjs/dist/abcjs-basic-min.js?url';

	let { abc, label, onpick, selected = null }: { abc: string; label: string; onpick?: (r: Range) => void; selected?: Range | null } = $props();

	let box = $state<HTMLDivElement>();
	let width = $state(0);
	let abcjs = $state<typeof import('abcjs') | null>(null);
	onMount(() => {
		const loaded = () => (globalThis as unknown as { ABCJS?: typeof import('abcjs') }).ABCJS ?? null;
		if ((abcjs = loaded())) return;
		const script = Object.assign(document.createElement('script'), { src: abcjsFile, onload: () => (abcjs = loaded()) });
		document.head.append(script);
	});

	// the title is on the sheet already; a comment of the same length keeps clicked positions true to the text
	const withoutTitle = (text: string) => text.replace(/^T:.*$/m, (t) => '%' + ' '.repeat(t.length - 1));

	$effect(() => {
		if (!abcjs || !box || !width) return;
		const w = Math.max(260, width - 8);
		const [tune] = abcjs.renderAbc(box, withoutTitle(abc), {
			add_classes: true, paddingleft: 0, paddingright: 0, paddingtop: 0, staffwidth: w,
			wrap: { minSpacing: 1.6, maxSpacing: 2.6, preferredMeasuresPerLine: w > 900 ? 4 : w > 520 ? 3 : 2 },
			format: { gchordfont: 'Atkinson Hyperlegible Next 15 bold', tempofont: 'Atkinson Hyperlegible Next 13' },
			...(onpick && { selectTypes: ['note'], selectionColor: '#1D5DAE', clickListener: (el) => { if (el.startChar != null && el.endChar != null) onpick({ start: el.startChar, end: el.endChar }); } })
		});
		// abcjs marks the clicked note itself; after an edit redraws the tune, the note is marked again from its range
		if (selected) (tune?.engraver as { rangeHighlight?: (a: number, b: number) => void } | undefined)?.rangeHighlight?.(selected.start, selected.end);
	});
</script>

<div class="staff" role={onpick ? "group" : "img"} aria-label={label} bind:this={box} bind:clientWidth={width}></div>

<style>
	/* abcjs finds the clicked note from coordinates relative to the nearest positioned box */
	.staff { position: relative; min-height: 120px; }
	.staff :global(svg) { display: block; }
	.staff :global(.abcjs-note_selected), .staff :global(.abcjs-note_selected *) { fill: var(--akordy-tlac); }
</style>
