<script lang="ts">
	// Posun: the song scrolls by itself while you play, at one of five speeds (kept in this browser). It stops at the
	// bottom of the page, when the song changes and on a second tap; scrolling by hand meanwhile just moves the place.
	import { onDestroy } from 'svelte';
	import { prefs, savePrefs } from '#lib/prefs.svelte.ts';
	import Play from '~icons/iconoven/play';
	import Pause from '~icons/iconoven/pause';

	let { song }: { song: number } = $props();

	// pixels a second for speeds 1 to 5: from a slow ballad to a fast song with short lines
	const PX = [10, 18, 28, 40, 55];
	let running = $state(false);
	let frame = 0;
	let last = 0;
	let carry = 0;

	function step(t: number) {
		if (!running) return;
		carry += ((t - (last || t)) / 1000) * PX[prefs.scrollSpeed - 1];
		last = t;
		const whole = Math.floor(carry);
		if (whole) { window.scrollBy(0, whole); carry -= whole; }
		if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1) stop();
		else frame = requestAnimationFrame(step);
	}
	function start() {
		running = true;
		last = 0;
		carry = 0;
		frame = requestAnimationFrame(step);
	}
	function stop() {
		running = false;
		// onDestroy runs on the server too, where no frame was ever asked for
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
	}
	const speed = (by: 1 | -1) => { prefs.scrollSpeed = Math.min(5, Math.max(1, prefs.scrollSpeed + by)); savePrefs(); };
	// another song: start from its top, standing
	$effect(() => { void song; stop(); });
	onDestroy(stop);
</script>

<div class="posun" role="group" aria-label="Posun">
	<button class="btn" aria-pressed={running} onclick={() => (running ? stop() : start())} title={running ? 'Zastaviť posun' : 'Posúvať pieseň'}>
		{#if running}<Pause width="20" height="20" aria-hidden="true" />{:else}<Play width="20" height="20" aria-hidden="true" />{/if}
		<small>Posun</small><b class="num">{prefs.scrollSpeed}</b>
	</button>
	{#if running}
		<button class="btn sq" onclick={() => speed(-1)} disabled={prefs.scrollSpeed <= 1} aria-label="Pomalší posun">−</button>
		<button class="btn sq" onclick={() => speed(1)} disabled={prefs.scrollSpeed >= 5} aria-label="Rýchlejší posun">+</button>
	{/if}
</div>

<style>
	.posun { display: flex; align-items: center; gap: 8px; }
	.posun > .btn:first-child { height: 48px; gap: 7px; }
	.posun small { font-size: 14px; color: var(--sivy); }
	.posun b { font: 800 22px/1 var(--display); }
	.posun > .btn[aria-pressed='true'] { border-color: var(--toner); }
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
