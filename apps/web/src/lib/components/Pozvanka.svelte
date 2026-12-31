<script lang="ts">
	// The QR code the others take a picture of to have the chords in their phones. The address in it only reads: it goes
	// with the plátno and cannot move it.
	import { encode } from 'uqr';
	import { page } from '$app/state';

	let { hra, open = $bindable(false) }: { hra: string; open?: boolean } = $props();
	const adresa = $derived(`${page.url.origin}/platno/${hra}/hudobnik`);
	const qr = $derived(encode(adresa, { ecc: 'M', border: 3 }));
	const cierne = $derived(qr.data.flatMap((r, y) => r.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join(''));
	let okno = $state<HTMLDialogElement>();
	$effect(() => {
		if (open) { if (!okno?.open) okno?.showModal(); } else okno?.close();
	});
</script>

<dialog bind:this={okno} aria-labelledby="pozv" onclose={() => (open = false)} onclick={(e) => { if (e.target === okno) open = false; }}>
	<div class="in">
		<h2 id="pozv">Akordy a text do mobilu</h2>
		{#if open}<svg viewBox="0 0 {qr.size} {qr.size}" shape-rendering="crispEdges" role="img" aria-label="QR kód na akordy"><path d={cierne} /></svg>{/if}
		<p>Naskenuj fotoaparátom, prihlásiť sa netreba. Alebo na <b>{page.url.host}</b> otvor Spevníky.</p>
		<button class="btn" onclick={() => (open = false)}>Zavrieť</button>
	</div>
</dialog>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	dialog{margin:auto;padding:0;border:0;border-radius:14px;background:var(--papier);color:var(--toner);max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px)}
	dialog::backdrop{background:rgba(20,24,28,.7)}
	.in{display:flex;flex-direction:column;align-items:center;gap:12px;padding:20px;text-align:center}
	h2{font:800 28px/1 var(--display)}
	svg{display:block;width:min(74vw,calc(100dvh - 230px),520px);min-width:180px;height:auto;background:#fff}
	p{max-width:380px;margin:0;font-size:16px;line-height:1.4}
	.btn{height:46px}
</style>
