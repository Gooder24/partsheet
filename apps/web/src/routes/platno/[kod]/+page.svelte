<script lang="ts">
	// What the projector or the TV shows: a background (black, a picture, a video in a loop or the live camera) and
	// the words over it, sized so the longest line of the song fits and the size does not jump between slides.
	// Keys, for a clicker or a keyboard plugged into this computer: right, PageDown, space or Enter is Ďalej; left,
	// PageUp or Backspace is Späť; B or . hides the words; 1, 2 and 3 pick the layout; F is the full screen.
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { connect } from '#lib/premietanie.svelte.ts';
	import { isLayout, stepAt, upcoming, type Layout } from '#lib/premietanie.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const live = connect(data.kod, 'platno');
	const stav = $derived(live.stav);
	const song = $derived(stav ? live.program[stav.pos.song] : undefined);
	const step = $derived(stav && !stav.blank ? stepAt(live.program, stav.pos) : null);
	const then = $derived(stav ? upcoming(live.program, stav.pos) : null);

	const LAYOUT = 'partsheet.platno.rozlozenie';
	let layout = $state<Layout>('plne');
	function setLayout(to: Layout) {
		layout = to;
		try { localStorage.setItem(LAYOUT, to); } catch { /* this once */ }
	}

	// the width of text per px of font size, in the face the words are set in
	let widthOf = $state<((text: string) => number) | null>(null);
	let w = $state(0);
	let h = $state(0);
	const LINE = 1.22;
	// how much of the screen the words may take, and the size they never exceed (a short song is not shouted)
	const BOX = { plne: { w: 0.9, h: 0.84, cap: 0.115 }, dole: { w: 0.92, h: 0.29, cap: 0.072 }, kapela: { w: 0.92, h: 0.42, cap: 0.085 } };
	const size = $derived.by(() => {
		const box = BOX[layout];
		const cap = h * box.cap;
		if (!song || !widthOf || !w || !h) return cap;
		let widest = 0;
		let most = 1;
		for (const s of song.steps) {
			most = Math.max(most, s.lines.length);
			for (const l of s.lines) widest = Math.max(widest, widthOf(l));
		}
		if (!widest) return cap;
		return Math.floor(Math.min(cap, (w * box.w) / widest, (h * box.h) / (most * LINE)) * ((stav?.look.pismo ?? 100) / 100));
	});

	let camera = $state<HTMLVideoElement>();
	let cameraError = $state('');
	$effect(() => {
		if (stav?.look.bg !== 'kamera' || !camera) return;
		let stream: MediaStream | null = null;
		let off = false;
		cameraError = '';
		const el = camera;
		navigator.mediaDevices?.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }).then((s) => {
			if (off) return s.getTracks().forEach((t) => t.stop());
			stream = s;
			el.srcObject = s;
		}, () => (cameraError = 'Kamera sa nedá otvoriť. Povoľ ju tomuto prehliadaču a pozri, či je zapojená.'))
			?? (cameraError = 'Tento prehliadač kameru nevie.');
		return () => {
			off = true;
			stream?.getTracks().forEach((t) => t.stop());
			el.srcObject = null;
		};
	});

	let clock = $state('');
	onMount(() => {
		if (!data.known) {
			// a code the server no longer knows (the screen was let go, or nobody took it over in a day)
			live.forget();
			try { localStorage.removeItem('partsheet.platno'); } catch { /* nothing kept */ }
			void goto(`/platno${page.url.search}`, { replace: true });
			return;
		}
		const asked = page.url.searchParams.get('ako');
		let kept: string | null = null;
		try { kept = localStorage.getItem(LAYOUT); } catch { /* the default */ }
		if (isLayout(asked)) setLayout(asked);
		else if (isLayout(kept)) layout = kept;
		try { localStorage.setItem('partsheet.platno', data.kod); } catch { /* this once */ }
		document.fonts.load('700 100px "Atkinson Hyperlegible Next"').finally(() => {
			const ctx = document.createElement('canvas').getContext('2d');
			if (!ctx) return;
			ctx.font = '700 100px "Atkinson Hyperlegible Next", sans-serif';
			widthOf = (text) => ctx.measureText(text).width / 100;
		});
		live.open();
		const tick = () => (clock = new Date().toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' }));
		tick();
		const timer = setInterval(tick, 10_000);
		return () => {
			clearInterval(timer);
			live.close();
		};
	});
	$effect(() => {
		if (!live.gone) return;
		live.forget();
		try { localStorage.removeItem('partsheet.platno'); } catch { /* nothing kept */ }
		void goto(`/platno${page.url.search}`, { replace: true });
	});

	const onkeydown = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || !stav?.claimed) return;
		if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) live.next();
		else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) live.prev();
		else if (e.key === 'b' || e.key === 'B' || e.key === '.') live.blank(!stav.blank);
		else if (e.key === '1') setLayout('plne');
		else if (e.key === '2') setLayout('dole');
		else if (e.key === '3') setLayout('kapela');
		else if (e.key === 'f' || e.key === 'F') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
		else return;
		e.preventDefault();
	};
	const place = $derived(stav ? `${stav.pos.song}:${stav.pos.step}:${stav.blank}` : '');
</script>

<svelte:head><title>{stav?.name || 'Plátno'}, Partsheet</title></svelte:head>
<svelte:window {onkeydown} />

<div class="platno {layout}" class:volne={!stav?.claimed} bind:clientWidth={w} bind:clientHeight={h} data-miesto={place}>
	{#if stav?.claimed}
		{#if stav.look.bg === 'obrazok'}<img class="pozadie" src={stav.look.url} alt="" />
		{:else if stav.look.bg === 'video'}<video class="pozadie" src={stav.look.url} autoplay loop muted playsinline></video>
		{:else if stav.look.bg === 'kamera'}<video class="pozadie" bind:this={camera} autoplay muted playsinline></video>{/if}
		{#if stav.look.bg !== 'cierna'}<div class="tma" style="opacity:{stav.look.tma / 100}"></div>{/if}

		{#if layout === 'kapela'}
			<div class="kapela-list" style="--pismo:{size}px">
				<header>
					<b>{song?.title ?? stav.name}</b>
					{#if song && stav.pos.step >= 0 && stav.pos.step < song.steps.length}<span class="num">{stav.pos.step + 1} / {song.steps.length}</span>{/if}
					<time class="num">{clock}</time>
				</header>
				<section class="teraz">
					{#if stav.blank}<p class="ticho">Slová sú skryté</p>
					{:else if step}
						<p class="sekcia"><b>{step.label}</b>{#if step.of > 1}<span class="num">{step.part}/{step.of}</span>{/if}{#if step.note}<em>{step.note}</em>{/if}</p>
						{#if step.lines.length}<div class="slova">{#each step.lines as l}<p>{l}</p>{/each}</div>
						{:else}<p class="ticho">Bez slov, na plátne je len pozadie</p>{/if}
					{:else if song}<p class="ticho">{stav.pos.step < 0 ? 'Pieseň je pripravená' : 'Koniec piesne'}</p>
					{:else}<p class="ticho">Program je prázdny</p>{/if}
				</section>
				<footer>
					<span>Ďalej</span>
					{#if then?.step}
						<b>{then.step.label}</b>
						<p>{then.step.lines.length ? then.step.lines.join(' / ') : `bez slov${then.step.note ? ', ' + then.step.note : ''}`}</p>
					{:else if then?.song}<p>pieseň {then.song.title}</p>
					{:else}<p>{then?.end ? 'koniec piesne' : 'koniec programu'}</p>{/if}
				</footer>
			</div>
		{:else}
			{#key place}
				<div class="slova" style="font-size:{size}px" transition:fade={{ duration: 160 }}>
					{#if step}{#each step.lines as l}<p>{l}</p>{/each}{/if}
				</div>
			{/key}
			{#if !stav.queue.length}<p class="pripravene">Plátno „{stav.name}“ je pripravené. V ovládači mu načítaj program.</p>{/if}
		{/if}
		{#if cameraError}<p class="hlasenie">{cameraError}</p>{/if}
		{#if !live.online}<span class="bez" title="Bez spojenia so serverom, klikátko funguje ďalej"></span>{/if}
	{:else if stav}
		<div class="parovanie">
			<p class="co">Toto plátno ešte nikto neovláda</p>
			<p class="kod">{data.kod}</p>
			<p class="ako">Na tablete alebo mobile otvor <b>{data.host}/premietanie</b>, prihlás sa a zadaj tento kód.</p>
		</div>
	{/if}
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.platno{position:fixed;inset:0;overflow:hidden;background:#000;color:#fff;cursor:none;font-family:var(--text)}
	.platno.volne{cursor:auto}
	.pozadie{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
	.tma{position:absolute;inset:0;background:#000}
	.slova{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
		font-weight:700;line-height:1.22;padding:0 5vw;text-shadow:0 .04em 0 rgba(0,0,0,.6),0 0 .5em rgba(0,0,0,.65)}
	.slova p{white-space:nowrap}
	.dole .slova{justify-content:flex-end;padding-bottom:5vh}
	.dole .tma{top:auto;height:44vh;background:linear-gradient(to top,#000 55%,transparent)}
	.pripravene{position:absolute;left:0;right:0;bottom:6vh;text-align:center;font-size:2.4vh;color:#9AA3AA}
	.hlasenie{position:absolute;left:2vw;bottom:2vh;font-size:2vh;color:#fff;background:var(--chyba);padding:.4em .8em;border-radius:10px}
	.bez{position:absolute;right:1.2vh;bottom:1.2vh;width:1vh;height:1vh;min-width:6px;min-height:6px;border-radius:50%;background:#9AA3AA;opacity:.7}

	.parovanie{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:3vh;text-align:center;padding:0 6vw}
	.parovanie .co{font:800 5vh/1.1 var(--display)}
	.parovanie .kod{font:800 22vh/1 var(--cisla);letter-spacing:.08em;background:#fff;color:var(--toner);padding:.08em .22em .02em}
	.parovanie .ako{font-size:3.2vh;line-height:1.4;color:#C9CED2;max-width:32em}
	.parovanie .ako b{color:#fff}

	.kapela-list{position:absolute;inset:0;display:grid;grid-template-rows:auto 1fr auto;padding:3vh 4vw;gap:2vh;background:rgba(0,0,0,.55)}
	.kapela-list header{display:flex;align-items:baseline;gap:2vw;font-size:3.4vh;color:#C9CED2}
	.kapela-list header b{font:800 4.6vh/1 var(--display);color:#fff;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
	.kapela-list time{color:#fff}
	.teraz{display:flex;flex-direction:column;justify-content:center;gap:2vh;min-height:0}
	.sekcia{display:flex;align-items:baseline;gap:1.6vw;font-size:3.6vh;color:#C9CED2}
	.sekcia b{font:800 11vh/1 var(--cisla);color:var(--texty)}
	.sekcia em{font-style:normal}
	.kapela-list .slova{position:static;align-items:flex-start;text-align:left;padding:0;font-size:var(--pismo);text-shadow:none}
	.ticho{font:800 7vh/1.1 var(--display);color:#C9CED2}
	.kapela-list footer{display:flex;align-items:baseline;gap:1.4vw;border-top:.3vh solid #545C63;padding-top:2vh;font-size:3.4vh;color:#C9CED2;min-width:0}
	.kapela-list footer b{font:800 5vh/1 var(--cisla);color:var(--texty)}
	.kapela-list footer p{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
	@media (prefers-reduced-motion:reduce){.slova{transition:none}}
</style>
