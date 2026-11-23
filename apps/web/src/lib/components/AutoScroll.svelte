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
		// a tab in the background or a locked screen sends no frames; the song goes on from where it was, not with a jump
		carry += (Math.min(t - (last || t), 100) / 1000) * PX[prefs.scrollSpeed - 1];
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

<button class="btn posun" aria-pressed={running} onclick={() => (running ? stop() : start())} title={running ? 'Zastaviť posun' : 'Posúvať pieseň'}>
	{#if running}<Pause width="20" height="20" aria-hidden="true" />{:else}<Play width="20" height="20" aria-hidden="true" />{/if}
	<small>Posun</small><b class="num">{prefs.scrollSpeed}</b>
</button>
<!-- while it runs the song scrolls away from the button above, so stop and speed stay at hand in the corner -->
{#if running}
	<div class="live" role="group" aria-label="Posun beží">
		<button class="btn" onclick={stop} title="Zastaviť posun" aria-label="Posun {prefs.scrollSpeed}, zastaviť"><Pause width="20" height="20" aria-hidden="true" /><small>Posun</small><b class="num">{prefs.scrollSpeed}</b></button>
		<button class="btn sq" onclick={() => speed(-1)} disabled={prefs.scrollSpeed <= 1} aria-label="Pomalší posun">−</button>
		<button class="btn sq" onclick={() => speed(1)} disabled={prefs.scrollSpeed >= 5} aria-label="Rýchlejší posun">+</button>
	</div>
{/if}

<style>
	.btn.posun, .live > .btn:first-child { height: 48px; gap: 7px; }
	small { font-size: 14px; color: var(--sivy); }
	b { font: 800 22px/1 var(--display); }
	.btn.posun[aria-pressed='true'] { border-color: var(--toner); }
	.live { position: fixed; right: 16px; bottom: 16px; z-index: 30; display: flex; gap: 8px; padding: 8px;
		background: var(--papier); border: 1.5px solid var(--linka); border-radius: 14px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.12); }
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
