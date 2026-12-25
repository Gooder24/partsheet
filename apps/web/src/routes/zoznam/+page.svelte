<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<script lang="ts">
	import '#lib/ds/inde.css';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Header from '#lib/components/Header.svelte';
	import DetailPiesne from '#lib/components/zoznam/DetailPiesne.svelte';
	import Pas from '#lib/components/zoznam/Pas.svelte';
	import Platformy from '#lib/components/zoznam/Platformy.svelte';
	import StavPiesne from '#lib/components/zoznam/StavPiesne.svelte';
	import { akcia, KTO, menoStavu, STAVY, VYSKYT } from '#lib/zoznam.ts';
	import { WEB } from '#lib/zoznamWeb.ts';
	import Spotify from '~icons/simple-icons/spotify';
	import YoutubeMusic from '~icons/simple-icons/youtubemusic';
	import { SITE } from '#lib/web.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const user = $derived(page.data.user);
	const cislo = new Intl.NumberFormat('sk-SK');
	const clen = (u: string | null) => data.pas.clenovia.find((c) => c.username === u);

	/** This page with some of its filters changed; null drops one. A form's action (?/stav) never stays in it. */
	function adresa(zmena: Record<string, string | number | null>) {
		const s = new URLSearchParams([...page.url.searchParams].filter(([k]) => !k.startsWith('/')));
		for (const [k, v] of Object.entries(zmena)) v === null ? s.delete(k) : s.set(k, String(v));
		const q = s.toString();
		return `/zoznam${q ? `?${q}` : ''}`;
	}
	// another filter starts from its first page, with no song open over the list
	const filter = (pole: string, v: string | null) => adresa({ [pole]: v, strana: null, p: null });
	const otvor = (key: string) => adresa({ p: key, strana: data.strana });

	let detail: HTMLElement | undefined = $state();
	// on a phone the open song takes the list's place: it starts at its top, and going back returns to where the list was
	let zoZoznamu = false;
	const naTelefone = (e: MouseEvent) => {
		zoZoznamu = true;
		if (matchMedia('(max-width: 900px)').matches) (e.currentTarget as HTMLElement).dataset.sveltekitReset = 'true';
	};
	const spat = (e: MouseEvent) => {
		if (!zoZoznamu) return;
		zoZoznamu = false;
		e.preventDefault();
		history.back();
	};
	// the filters scroll sideways on a phone: the chosen one is always in view
	let filtre: HTMLElement | undefined = $state();
	$effect(() => {
		void data.f;
		for (const ch of filtre?.querySelectorAll<HTMLElement>('.fchip[aria-current]') ?? []) {
			const rad = ch.parentElement!;
			const vlavo = ch.offsetLeft - rad.offsetLeft - 14;
			if (vlavo < rad.scrollLeft || vlavo + ch.offsetWidth + 28 > rad.scrollLeft + rad.clientWidth) rad.scrollLeft = vlavo;
		}
	});
	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, .menu')) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			const o = e.key === 'ArrowDown' ? 1 : -1;
			const at = data.riadky.findIndex((r) => r.key === data.detail?.key);
			const dalsi = data.riadky[at + o];
			if (at < 0 || !dalsi) return;
			e.preventDefault();
			document.getElementById(`r-${dalsi.key}`)?.scrollIntoView({ block: 'nearest' });
			goto(otvor(dalsi.key), { replace: true, reset: false });
		} else if (e.key === 'm' && user) detail?.querySelector<HTMLButtonElement>('[data-vziat]')?.click();
		else if (e.key === 'Escape' && data.vybrana) goto(adresa({ p: null }), { reset: false });
	}
</script>

<svelte:head><title>{WEB.nadpis}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

<Header mode="zoznam" q={data.f.q} list />
<div class="zoz" class:otvorena={data.vybrana}>
	<main>
		<h1>{WEB.nadpis}</h1>
		<p class="uvod">{cislo.format(data.celkom.spolu)} piesní, {cislo.format(data.celkom.vSpevniku)} z nich už je v spevníku. <span class="dlhe">Hotovú pieseň si rovno zahráš, chýbajúcu pridáš do spevníka.</span></p>
		<p class="pocuvat"><a class="btn" href={WEB.spotify}><Spotify width="18" height="18" style="color:#1DB954" aria-hidden="true" />Playlist na Spotify</a>{#if WEB.youtube}
			<a class="btn" href={WEB.youtube.url}><YoutubeMusic width="18" height="18" style="color:#FF0000" aria-hidden="true" />Playlist na YouTube Music</a>{/if}</p>
		{#if WEB.youtube?.hotovy}<p class="uvod">Na YouTube Music ešte nie sú všetky piesne. Pribúdajú postupne, hotový bude okolo {WEB.youtube.hotovy}.</p>{/if}

		<Pas pas={data.pas} celkom={data.celkom} chyba={form?.chyba && (form.co === 'dalsia' || form.co === 'nahodna') ? form.chyba : null} />

		<div class="filtre" bind:this={filtre}>
			<nav aria-label="Stav piesne">
				<a class="fchip" href={filter('stav', null)} aria-current={!data.f.stav || undefined} data-sveltekit-reset="false">Všetky <span class="n">{cislo.format(data.vStave)}</span></a>
				{#each STAVY as s}
					<a class="fchip" href={filter('stav', s.id)} aria-current={data.f.stav === s.id || undefined} data-sveltekit-reset="false">
						<i class="bod" style="--sc:var(--st-{s.id})"></i>{s.meno} <span class="n">{cislo.format(data.pocty[s.id])}</span></a>
				{/each}
			</nav>
			<div class="kde-kto">
				<nav aria-label="Kde pieseň je">
					{#each VYSKYT as v}
						<a class="fchip" href={filter('playlist', v.id === 'vsetky' ? null : v.id)} aria-current={data.f.vyskyt === v.id || undefined} data-sveltekit-reset="false">{v.id === 'vsetky' ? 'Všade' : v.meno}</a>
					{/each}
				</nav>
				{#if user}
					<nav aria-label="Kto má pieseň">
						{#each KTO as k}
							<a class="fchip" href={filter('kto', k.id === 'vsetky' ? null : k.id)} aria-current={data.f.kto === k.id || undefined} data-sveltekit-reset="false">{k.id === 'vsetky' ? 'Hocikto' : k.meno}</a>
						{/each}
					</nav>
				{/if}
			</div>
		</div>

		<p class="kolko" role="status">
			{#if data.f.q}Hľadanie „{data.f.q}“: {cislo.format(data.najdenych)}. <a class="lnk" href={filter('q', null)}>Zrušiť hľadanie</a>
			{:else if data.stran > 1}Strana {data.strana} z {data.stran}{/if}
		</p>

		{#if data.riadky.length}
			<!-- not on hover: every row passed by the pointer would load the page again -->
			<ul class="piesne" data-sveltekit-preload-data="tap">
				{#each data.riadky as r (r.key)}
					{@const a = akcia(r, !!user, WEB)}
					{@const c = clen(r.clen)}
					<li class="riadok" id="r-{r.key}" class:vybrany={r.key === data.detail?.key} class:naozaj={data.vybrana}>
						<span class="poz">{r.pozicia ? `#${r.pozicia}` : ''}</span>
						<div class="stred">
							<a class="nazov" href={otvor(r.key)} aria-current={r.key === data.detail?.key || undefined} data-sveltekit-reset="false" onclick={naTelefone}>{r.title}</a>
							<p class="kto">{r.artist}</p>
							<p class="kde"><Platformy {r} />{#if r.clen && c}<span class="nick" style={c.farba ? `--nick:${c.farba}` : ''}>{c.meno}</span>{/if}</p>
							{#if r.poznamka && r.stav === 'edge'}<p class="dovod">{r.poznamka}</p>{/if}
						</div>
						<div class="vpravo">
							<StavPiesne stav={r.stav} />
							{#if a}<a class="btn sm" class:pri={a.druh === 'hraj'} class:over={a.druh === 'over'} href={a.href} aria-label="{a.text}: {r.title}">{a.text}</a>{/if}
						</div>
					</li>
				{/each}
			</ul>
		{:else if data.celkom.spolu}
			<p class="nic">Tomuto výberu nezodpovedá žiadna pieseň. <a class="lnk" href="/zoznam">Zobraziť všetky</a></p>
		{:else}
			<p class="nic">Zoznam je zatiaľ prázdny.</p>
		{/if}

		{#if data.stran > 1}
			<nav class="strany" aria-label="Strany zoznamu">
				{#if data.strana > 1}<a class="btn" href={adresa({ strana: data.strana - 1, p: null })} rel="prev">Predošlá strana</a>{/if}
				<span>{data.strana} / {data.stran}</span>
				{#if data.strana < data.stran}<a class="btn" href={adresa({ strana: data.strana + 1, p: null })} rel="next">Ďalšia strana</a>{/if}
			</nav>
		{/if}
	</main>

	{#if data.detail}
		<aside bind:this={detail} aria-label="Pieseň {data.detail.title}{data.detail.stav ? `, ${menoStavu(data.detail.stav)}` : ''}">
			<a class="btn sm spat" href={adresa({ p: null })} onclick={spat}>Späť na zoznam</a>
			{#key data.detail.key}
				<DetailPiesne r={data.detail} clenovia={data.pas.clenovia} ja={data.pas.ja?.username ?? null} chyba={form?.chyba ? { co: form.co, text: form.chyba } : null} search={adresa({ p: data.detail.key }).slice('/zoznam?'.length)} />
			{/key}
		</aside>
	{/if}
</div>

<style>
	.zoz { display: grid; grid-template-columns: minmax(0, 1fr) 400px; gap: 28px; max-width: 1320px; padding: 26px 24px 80px; align-items: start; }
	h1 { font: 800 32px/1.05 var(--display); }
	.uvod { color: var(--sivy); font-size: 15.5px; line-height: 1.45; margin: 6px 0 16px; max-width: 640px; }

	.pocuvat { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
	.filtre { display: flex; flex-direction: column; gap: 8px; margin: 18px 0 12px; }
	.filtre nav { display: flex; flex-wrap: wrap; gap: 6px; }
	.kde-kto { display: flex; flex-wrap: wrap; gap: 8px 22px; }
	.fchip { display: inline-flex; align-items: center; gap: 7px; height: 36px; padding: 0 12px; border: 1.5px solid var(--linka); border-radius: 10px; background: var(--papier); font-size: 14.5px; white-space: nowrap; transition: border-color var(--pohyb); }
	.fchip:hover { border-color: var(--sivy); }
	.fchip[aria-current] { background: var(--toner); border-color: var(--toner); color: var(--papier); font-weight: 700; }
	.fchip .n { font: 700 15px/1 var(--display); font-variant-numeric: tabular-nums; color: var(--sivy); }
	.fchip[aria-current] .n { color: #C9CED2; }
	.bod { width: 10px; height: 10px; border-radius: 50%; background: var(--sc); flex: none; }
	.fchip[aria-current] .bod { box-shadow: 0 0 0 1.5px var(--papier); }
	.kolko { font-size: 14.5px; color: var(--sivy); margin-bottom: 8px; min-height: 20px; }

	.piesne { list-style: none; display: flex; flex-direction: column; gap: 8px; }
	.riadok { position: relative; display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 12px; align-items: center; background: var(--papier); border: 1px solid var(--linka); border-radius: 14px; padding: 11px 14px 11px 8px;
		scroll-margin: 80px 0 16px; transition: border-color var(--pohyb); }
	.riadok:hover { border-color: var(--sivy); }
	.riadok.vybrany { border-color: var(--toner); box-shadow: 0 0 0 1px var(--toner); }
	.poz { font: 800 22px/1 var(--cisla); color: var(--sivy); text-align: right; font-variant-numeric: tabular-nums; }
	.nazov { font: 800 20px/1.12 var(--display); }
	.nazov::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
	.kto { font-size: 14.5px; color: var(--sivy); line-height: 1.35; margin-top: 1px; }
	.kde { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; font-size: 14px; }
	.dovod { font-size: 14px; line-height: 1.4; margin-top: 6px; color: #6E2E2E; }
	.vpravo { display: flex; flex-direction: column; align-items: flex-end; gap: 7px; }
	.vpravo .btn { position: relative; z-index: 1; font-weight: 700; }
	.vpravo .btn.over { border-color: var(--st-review); }
	.nic { background: var(--papier); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; font-size: 15.5px; }
	.strany { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 18px; font: 700 17px/1 var(--display); font-variant-numeric: tabular-nums; }

	aside { position: sticky; top: 90px; max-height: calc(100vh - 106px); overflow-y: auto; background: var(--papier); border: 1px solid var(--linka); border-radius: 14px; padding: 18px; }
	.spat { display: none; }

	@media (max-width: 1100px) { .zoz { grid-template-columns: minmax(0, 1fr) 350px; gap: 18px; } }
	/* a phone shows the list, and a song opened from it instead of the list */
	@media (max-width: 900px) {
		.zoz { grid-template-columns: minmax(0, 1fr); padding: 14px 14px 80px; }
		.zoz:not(.otvorena) aside, .zoz.otvorena main { display: none; }
		aside { position: static; max-height: none; }
		.spat { display: inline-flex; height: 42px; margin-bottom: 14px; }
		h1 { font-size: 28px; }
		.uvod { margin-bottom: 12px; }
		.dlhe { display: none; }
		.kde-kto { flex-direction: column; flex-wrap: nowrap; }
		.filtre nav { flex-wrap: nowrap; overflow-x: auto; margin: 0 -14px; padding: 3px 14px; scrollbar-width: none; }
		.fchip { height: 42px; flex: none; }
		.riadok { grid-template-columns: minmax(0, 1fr) auto; padding: 12px 14px; gap: 10px; }
		.riadok.vybrany:not(.naozaj) { border-color: var(--linka); box-shadow: none; }
		.poz { position: static; grid-column: 1 / -1; text-align: left; font-size: 17px; margin-bottom: -8px; }
		.poz:empty { display: none; }
		.vpravo .btn { height: 42px; }
	}
</style>
