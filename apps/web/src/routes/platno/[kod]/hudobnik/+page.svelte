<script lang="ts">
	// What the musicians have in front of them while the plátno shows the words: the whole song with chords in the key
	// the songbook plays it in, the lines being sung marked, and what comes next. It follows the plátno by itself; a
	// song opened by hand stays until the way back is pressed. With „Vediem plátno“ on, the one who plays moves the
	// plátno from here (keys, a clicker or Ďalej and Späť), so the chords and the words never part; Predošlá and Ďalšia
	// still only look at another song and leave the plátno where it is.
	import { onMount, tick } from 'svelte';
	import { connect } from '#lib/premietanie.svelte.ts';
	import { samCtrl } from '#lib/samCtrl.ts';
	import { stepAt, upcoming } from '#lib/premietanie.ts';
	import { akordovy, doplnAkordy, hraSa, lenSlova, riadkySlajdu, vedlaSeba, type ProgAkordy } from '#lib/akordy.ts';
	import Pozvanka from '#lib/components/Pozvanka.svelte';
	import { keepAwake } from '#lib/wakeLock.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const live = connect(data.kod, 'hudobnik');
	const stav = $derived(live.stav);
	// svelte-ignore state_referenced_locally
	let akordy = $state.raw<{ prog: number; ton: number; songs: ProgAkordy[] } | null>(data.akordy);
	let nacitava = '', overene = false;
	$effect(() => {
		const chce = stav && `${stav.prog}:${stav.ton ?? 0}`;
		// a page kept in the phone can have the same song in the key of the last time
		if (chce && !overene) {
			overene = true;
			if (akordy && chce !== `${akordy.prog}:${akordy.ton}`) akordy = null;
		}
		if (!chce || nacitava === chce || (akordy && chce === `${akordy.prog}:${akordy.ton}`)) return;
		nacitava = chce;
		void fetch(`/platno/${data.kod}/akordy.json`, { cache: 'no-store' }).then(async (r) => { if (r.ok) akordy = await r.json(); })
			.catch(() => { /* asked again with the next change */ }).finally(() => { if (nacitava === chce) nacitava = ''; });
	});

	// the song opened by hand, null while the page goes with the plátno
	let vlastna = $state<number | null>(null);
	const hra = $derived(stav?.pos.song ?? data.hra);
	const i = $derived(vlastna ?? hra);
	// by the song too, not the place alone: these chords can be of the program before a change, or from the last opening
	const naMieste = (k: number) => (!stav || akordy?.songs[k]?.id === stav.queue[k] ? akordy?.songs[k] : undefined);
	const song = $derived(naMieste(i));
	const ide = $derived(vlastna === null || vlastna === hra);
	const step = $derived(stav && ide ? stepAt(live.program, stav.pos) : null);
	const then = $derived(stav ? upcoming(live.program, stav.pos) : null);
	const dalsia = $derived(naMieste(hra + 1));
	// whoever plays sees chords over every stanza, whoever sings the words alone; this device remembers which
	const POHLAD = 'partsheet.hudobnik.pohlad';
	let text = $state(false);
	const zobraz = (t: boolean) => {
		text = t;
		try { localStorage.setItem(POHLAD, t ? 'text' : 'akordy'); } catch { /* this once */ }
	};
	const kroky = $derived(live.program[i]?.id === song?.id ? (live.program[i]?.steps ?? []) : []);
	const zapis = $derived(song?.content.replace(/\r\n?/g, '\n').split('\n') ?? []);
	const doplneny = $derived(text ? { lines: lenSlova(zapis), doplnene: new Set<number>() } : doplnAkordy(zapis, kroky));
	const lines = $derived(doplneny.lines);
	const spieva = $derived(riadkySlajdu(lines, step));
	const teraz = $derived(text ? spieva : hraSa(lines, kroky, step));
	const prvy = $derived(teraz.size ? Math.min(...teraz) : -1);

	const PISMO = 'partsheet.hudobnik.pismo';
	let vlastne = $state<number | null>(null); // the size set by hand; without it a wide screen picks its own
	let zaklad = $state(0); // 0 until the page runs, the style below has the same sizes for that time
	const zvacsi = (o: number) => {
		vlastne = Math.min(40, Math.max(12, px + o));
		try { localStorage.setItem(PISMO, String(vlastne)); } catch { /* this once */ }
	};
	let list = $state<HTMLElement>();
	// the parts side by side where the screen is wide enough, so nothing has to be scrolled while playing
	let sirka = $state(0), vyska = $state(0), znak = $state(0);
	const OKRAJ = 20;
	const vedla = $derived(znak && sirka >= 700 ? vedlaSeba(lines, sirka - 2 * OKRAJ - 10, vyska - 2 * OKRAJ, znak, vlastne ?? 15, vlastne ?? 30) : null);
	const px = $derived(vlastne ?? vedla?.px ?? (text ? zaklad + 4 : zaklad));
	onMount(() => {
		const zmeraj = () => {
			if (!list) return;
			const s = document.createElement('span');
			s.textContent = 'M'.repeat(50);
			s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:100px var(--mono)';
			list.append(s);
			znak = s.getBoundingClientRect().width / 5000;
			s.remove();
		};
		zmeraj();
		// the letters it is measured in may come later
		void document.fonts.load('100px "Atkinson Hyperlegible Mono"').finally(zmeraj);
		// the title of the next song can be the first one with these letters: they come now, not while it is played
		void document.fonts.load('800 30px "Sofia Sans Condensed"', 'č');
	});
	// the lines being sung stay in the upper third, a new song starts at its top
	$effect(() => {
		void i;
		void list?.scrollTo({ top: 0, left: 0 });
	});
	$effect(() => {
		const at = prvy;
		if (at < 0) return;
		void tick().then(() => {
			const el = list?.querySelector<HTMLElement>(`[data-r="${at}"]`);
			if (el && list) list.scrollTo({ top: vedla ? 0 : el.offsetTop - list.clientHeight * 0.28, left: vedla ? (el.closest<HTMLElement>('.stlpec')?.offsetLeft ?? 0) - list.clientWidth * 0.3 : 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		});
	});
	onMount(() => {
		let kept = 0;
		try { text = localStorage.getItem(POHLAD) === 'text'; } catch { /* the chords */ }
		try { kept = Number(localStorage.getItem(PISMO)); } catch { /* the default */ }
		vlastne = kept >= 12 && kept <= 40 ? kept : null;
		zaklad = innerWidth < 600 ? 14 : 20;
		live.open();
		const spi = keepAwake();
		const ctrl = samCtrl(() => vedie && stav && live.blank(!stav.blank));
		return () => { live.close(); spi(); ctrl(); };
	});
	const transponuj = (o: number) => { if (song) void live.ask({ op: 'ton', id: song.id, o }); };
	const ukaz = (k: number) => { if (akordy?.songs[k]) vlastna = k === hra ? null : k; };

	// this device moves the plátno; remembered for this plátno until it is switched off
	// svelte-ignore state_referenced_locally
	const VEDIE = `partsheet.hudobnik.vedie.${data.kod}`;
	let vedie = $state(false);
	onMount(() => { if (!data.cita) try { vedie = localStorage.getItem(VEDIE) === '1'; } catch { /* off */ } });
	const prepni = () => {
		vedie = !vedie;
		try { if (vedie) localStorage.setItem(VEDIE, '1'); else localStorage.removeItem(VEDIE); } catch { /* this once */ }
	};
	// the QR code for the others is over the chords only until the words move
	let pozvat = $state(false);
	const kdeje = $derived(`${stav?.pos.song}:${stav?.pos.step}`);
	$effect(() => {
		void kdeje;
		pozvat = false;
	});

	// from where the plátno is, also when another song was open here
	const dalej = () => { vlastna = null; live.next(); };
	const spat = () => { vlastna = null; live.prev(); };

	const onkeydown = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		// space on a focused button presses it
		const naTlacidle = e.target instanceof HTMLElement && !!e.target.closest('button');
		if (vedie && (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !naTlacidle))) dalej();
		else if (vedie && (e.key === 'ArrowLeft' || e.key === 'PageUp')) spat();
		else if (e.key === 'ArrowRight' || e.key === 'PageDown') ukaz(i + 1);
		else if (e.key === 'ArrowLeft' || e.key === 'PageUp') ukaz(i - 1);
		else if (e.key === 'Escape') vlastna = null;
		else if (e.key === '+') zvacsi(1);
		else if (e.key === '-') zvacsi(-1);
		else return;
		e.preventDefault();
	};
</script>

<svelte:head><title>{stav?.name || data.name}, pre hudobníkov, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

{#snippet riadok(r: number)}{@const line = (lines[r] ?? '').trimEnd()}<span class="r" class:teraz={teraz.has(r)} class:spieva={spieva.has(r) && !teraz.has(r)} class:doplnene={doplneny.doplnene.has(r)} data-r={r}>{#if !text && akordovy(line)}<b>{line}</b>{:else}{line || ' '}{/if}</span>{/snippet}

{#snippet tonina()}{#if song?.key && !data.cita && !text}<span class="ton" role="group" aria-label="Tónina"><button aria-label="O poltón nižšie" disabled={!stav} onclick={() => transponuj(-1)}>−</button><b>{song.key}</b><button aria-label="O poltón vyššie" disabled={!stav} onclick={() => transponuj(1)}>+</button></span>{/if}{/snippet}

<div class="hud">
	<header>
		<div class="co">
			<h1>{song?.title ?? (live.gone ? 'Toto plátno už nie je' : stav && !stav.queue.length ? 'Program je prázdny' : 'Načítavam')}</h1>
			<p>{#if song}{#if song.key && (data.cita || text)}<b class="key">{song.key}</b>{/if}{@render tonina()}{#if song.kapo}<span>kapo {song.kapo}</span>{/if}<span>{i + 1}. z {akordy!.songs.length}</span>{/if}
				{#if !live.online}<span class="bez" role="status">bez spojenia, skúšam znova</span>{:else if live.error}<span class="bez" role="alert">{live.error}</span>{/if}</p>
		</div>
		<div class="ovl">
			<div class="pohlad" role="group" aria-label="Čo ukázať"><button aria-pressed={!text} onclick={() => zobraz(false)}>Akordy</button><button aria-pressed={text} onclick={() => zobraz(true)}>Text</button></div>
			{#if !data.cita}
				{#if stav?.hra}<button class="btn" onclick={() => (pozvat = true)}>QR kód</button>{/if}
				<button class="btn" class:zap={vedie} aria-pressed={vedie} onclick={prepni}>Vediem plátno</button>
			{/if}
			{#if vedie}
				<button class="btn" disabled={!stav?.queue.length} onclick={spat}>Späť</button>
				<button class="btn pri" disabled={!stav?.queue.length} onclick={dalej}>Ďalej</button>
			{/if}
			<button class="btn" disabled={i <= 0} onclick={() => ukaz(i - 1)}>Predošlá</button>
			<button class="btn" disabled={!akordy || i >= akordy.songs.length - 1} onclick={() => ukaz(i + 1)}>Ďalšia</button>
			<button class="btn aa" aria-label="Menšie písmo" onclick={() => zvacsi(-2)}>A−</button>
			<button class="btn aa" aria-label="Väčšie písmo" onclick={() => zvacsi(2)}>A+</button>
		</div>
	</header>
	{#if !ide && naMieste(hra)}<button class="spat" onclick={() => (vlastna = null)}>Späť na pieseň, ktorá sa premieta: <b>{naMieste(hra)!.title}</b></button>{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (the keyboard scrolls it) -->
	<main bind:this={list} bind:clientWidth={sirka} bind:clientHeight={vyska} class:vedla={!!vedla} class:text tabindex="0" aria-label={text ? 'Text' : 'Akordy'}>
		{#if song && vedla}{#each vedla.stlpce as st, k (k)}<pre class="stlpec" style="font-size:{px}px">{#each st as r, n (n)}{@render riadok(r)}{/each}</pre>{/each}
		{:else if song}<pre style:font-size={px ? `${px}px` : undefined}>{#each lines as _, r (r)}{@render riadok(r)}{/each}</pre>{/if}
	</main>
	<footer>
		<p><span>Na plátne</span> {#if stav?.blank}<b>slová sú skryté</b>{:else if stav && stepAt(live.program, stav.pos)}<b>{stepAt(live.program, stav.pos)!.label}</b>{:else}<b>zatiaľ bez slov</b>{/if}</p>
		<p class="potom"><span>Ďalej</span> <b>{then?.step ? then.step.label : then?.song ? 'ďalšia pieseň' : 'koniec'}</b>{#if then?.step?.lines.length}{' '}{then.step.lines[0]}{/if}</p>
		{#if dalsia}<p class="potom"><span>Potom</span> <b>{dalsia.title}</b>{#if dalsia.key}{' '}v {dalsia.key}{/if}</p>{/if}
	</footer>
</div>
{#if stav?.hra}<Pozvanka hra={stav.hra} bind:open={pozvat} />{/if}

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.hud{position:fixed;inset:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto;background:var(--stol);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
	header{grid-row:1;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:12px 20px;border-bottom:4px solid var(--akordy)}
	.co{flex:1 1 220px;min-width:0}
	h1{font:800 30px/1.05 var(--display)}
	.co p{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;font-size:15.5px;color:var(--sivy);margin-top:5px}
	.key{background:var(--akordy);color:var(--toner);border-radius:6px;padding:2px 9px;font:800 19px/1.2 var(--display)}
	.ton{display:inline-flex;align-items:center;height:38px;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier);overflow:hidden}
	.ton button{width:46px;height:100%;border:0;background:none;color:var(--toner);font:700 22px/1 var(--text);cursor:pointer}
	.ton button:hover{background:var(--stol)}
	.ton b{min-width:44px;text-align:center;font:800 19px/1 var(--display)}
	.bez{color:var(--chyba);font-weight:700}
	.ovl{display:flex;flex-wrap:wrap;gap:8px}
	.ovl .btn{height:46px}
	.pohlad{display:flex;gap:3px;height:46px;border:1.5px solid var(--linka);border-radius:10px;padding:3px;background:var(--papier)}
	.pohlad button{border:0;border-radius:7px;background:none;color:var(--toner);font:400 15.5px var(--text);padding:0 13px;cursor:pointer}
	.pohlad button[aria-pressed=true]{background:var(--toner);color:var(--papier);font-weight:700}
	.ovl .zap{background:var(--akordy);border-color:var(--akordy);color:var(--toner);font-weight:700}
	.spat{grid-row:2;min-height:48px;border:0;background:var(--toner);color:#fff;font:400 16px/1.3 var(--text);padding:8px 20px;text-align:left;cursor:pointer}
	main{grid-row:3;position:relative;overflow:auto;background:var(--papier);padding:20px;outline-offset:-3px;-webkit-overflow-scrolling:touch}
	pre{font-family:var(--mono);font-size:20px;line-height:1.32;width:max-content;min-width:100%}
	.vedla{display:flex;align-items:flex-start;gap:0;overflow:auto hidden}
	.vedla pre{flex:none;min-width:0;padding-right:2em}
	.vedla pre:last-child{padding-right:0}
	.text pre{font-family:var(--text)}
	.text:not(.vedla) pre{width:auto;white-space:pre-wrap}
	.r{display:block;padding:0 8px;margin:0 -8px;border-radius:4px}
	.r b{color:var(--akordy-tlac)}
	/* chords carried over from the first stanza stand where they are guessed to, so they are lighter than the written ones */
	.doplnene b{font-weight:400}
	/* the words being sung while the chords to them are lit elsewhere */
	.spieva{box-shadow:inset 3px 0 var(--akordy-tlac)}
	.teraz{background:color-mix(in srgb,var(--akordy) 32%,white)}
	footer{grid-row:4;display:flex;flex-wrap:wrap;gap:6px 34px;border-top:1px solid var(--linka);padding:12px 20px;font-size:16px;line-height:1.35}
	footer span{color:var(--sivy)}
	.potom{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
	@media (max-width:599.98px){pre{font-size:14px}}
	@media (max-width:600px){header{padding:10px 14px}.ovl .btn{flex:1;justify-content:center;padding:0 10px}.pohlad{flex:2 1 170px}.pohlad button{flex:1}main{padding:14px}footer{padding:10px 14px}h1{font-size:25px}}
</style>
