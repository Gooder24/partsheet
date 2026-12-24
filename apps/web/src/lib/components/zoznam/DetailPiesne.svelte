<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { akcia, POCUVAT_SEKUND, STAVY, XP, ytOdkaz } from '#lib/zoznam.ts';
	import { WEB } from '#lib/zoznamWeb.ts';
	import { nacitajZisk } from '#lib/zisk.svelte.ts';
	import type { Clen, Detail } from '#lib/server/zoznam.ts';
	import Platformy from './Platformy.svelte';
	import StavPiesne from './StavPiesne.svelte';

	// search: the page's filters with this song open, so an answer to a form comes back to the same place
	let { r, clenovia, ja, chyba, search }: { r: Detail; clenovia: Clen[]; ja: string | null; chyba: { co: string; text: string } | null; search: string } = $props();

	const a = $derived(akcia(r, !!ja, WEB));
	const clen = (u: string | null) => clenovia.find((c) => c.username === u);
	const drzi = $derived(clen(r.clen));
	const moja = $derived(!!ja && r.clen === ja);
	const dlzka = $derived(r.trvanie ? `${Math.floor(r.trvanie / 60000)}:${String(Math.floor(r.trvanie / 1000) % 60).padStart(2, '0')}` : '');
	const spotify = $derived(r.spotifyId ? `https://open.spotify.com/track/${r.spotifyId}` : `https://open.spotify.com/search/${encodeURIComponent(`${r.title} ${r.artist}`)}`);
	const VERDIKT = { sedi: 'nahrávka sedí', ina: 'iná verzia', sporny: 'sporný typ' } as const;

	let caka = $state(false);
	const posli: SubmitFunction = () => {
		caka = true;
		return async ({ update }) => {
			await update({ reset: false });
			caka = false;
			nacitajZisk();
		};
	};
	const kam = (akcia: string) => `?/${akcia}&${search}`;

	// a verdict counts after POCUVAT_SEKUND of listening; the server measures it, this only shows it
	let zostava = $state(0);
	$effect(() => {
		if (r.pocuvam === null) return;
		const koniec = Date.now() + (POCUVAT_SEKUND - r.pocuvam) * 1000 + 500;
		const tik = () => (zostava = Math.min(POCUVAT_SEKUND, Math.max(0, Math.ceil((koniec - Date.now()) / 1000))));
		tik();
		const t = setInterval(tik, 500);
		return () => clearInterval(t);
	});
</script>

{#snippet zla(co: string)}{#if chyba?.co === co}<p class="err" role="alert">{chyba.text}</p>{/if}{/snippet}

<div class="det">
	<div class="stitky"><StavPiesne stav={r.stav} /><Platformy {r} />{#if r.pozicia}<span class="num">#{r.pozicia}</span>{/if}</div>
	<div>
		<h2>{r.title}</h2>
		<p class="kto">{r.artist}{#if dlzka}{` · ${dlzka}`}{/if}</p>
	</div>

	{#if a}<a class="btn pri hlavne" href={a.href}>{a.dlhy}</a>{/if}
	{#if a?.druh === 'over' && r.piesen}<a class="lnk" href="/chords/song/{r.piesen.id}?text">Len otvoriť pieseň</a>{/if}

	{#if r.poznamka}<p class="pozn" class:sporna={r.stav === 'edge'}>{r.poznamka}</p>{/if}
	{#if r.nesedi}<p class="pozn sporna">Podľa posluchu je nahrávka v odkaze iná verzia. Doplň lepší odkaz.</p>{/if}

	<div class="odkazy">
		{#if r.yt}<a class="btn sm" href={ytOdkaz(r.yt)} target="_blank" rel="noopener noreferrer">Pustiť na YouTube</a>{/if}
		{#if r.spotify}<a class="btn sm" href={spotify} target="_blank" rel="noopener noreferrer">{r.spotifyId ? 'Pustiť na Spotify' : 'Hľadať na Spotify'}</a>{/if}
	</div>

	{#if ja}
		{#if r.yt || r.spotifyId}
			<section>
				<h3>Nahrávka</h3>
				{#if r.pocuvam !== null}
					{#if r.yt}
						<iframe class="yt" src="https://www.youtube-nocookie.com/embed/{r.yt}?rel=0" title="Video: {r.title}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
					{:else}
						<iframe class="sp" src="https://open.spotify.com/embed/track/{r.spotifyId}" title="Spotify: {r.title}" allow="encrypted-media"></iframe>
					{/if}
					<p class="tip">{zostava ? `Počúvaj, verdikt môžeš dať o ${zostava} s.` : 'Je to táto pieseň od tohto interpreta?'}</p>
					<form method="POST" action={kam('verdikt')} use:enhance={posli} class="rad">
						<input type="hidden" name="key" value={r.key} />
						<button class="btn sm" name="verdikt" value="sedi" disabled={caka || zostava > 0}>Sedí</button>
						<button class="btn sm" name="verdikt" value="ina" disabled={caka || zostava > 0}>Iná verzia</button>
						<button class="btn sm" name="verdikt" value="sporny" disabled={caka || zostava > 0}>Sporný typ</button>
					</form>
				{:else}
					<form method="POST" action={kam('pocuvaj')} use:enhance={posli}>
						<input type="hidden" name="key" value={r.key} />
						<button class="btn sm" disabled={caka}>{r.mojVerdikt ? 'Vypočuť znova' : 'Overiť počúvaním'} {#if r.xpZaPocuvanie}<b>+{XP.pocuvanie.body} XP</b>{/if}</button>
					</form>
				{/if}
				{@render zla('verdikt')}{@render zla('pocuvaj')}
				{#if r.pocuvania.length}<ul class="log">{#each r.pocuvania as p}<li>{clen(p.username)?.meno ?? p.username}: {VERDIKT[p.verdikt]}{p.platny ? '' : ' (starý odkaz)'}</li>{/each}</ul>{/if}
			</section>
		{/if}

		<section>
			<h3>Stav</h3>
			<form method="POST" action={kam('stav')} use:enhance={posli} class="stavy">
				<input type="hidden" name="key" value={r.key} />
				{#each STAVY as s}
					<button name="stav" value={s.id} aria-pressed={r.stav === s.id} style="--sc:var(--st-{s.id})" disabled={caka || (!!r.stavy[s.id] && r.stav !== s.id && r.stav !== 'edge')} title={r.stavy[s.id] ?? undefined}><i></i>{s.meno}</button>
				{/each}
			</form>
			{#if !r.piesen}<p class="tip">Na kontrolu a Hotové sa pieseň zmení sama, keď je v spevníku.</p>
			{:else if !r.piesen.upravi}<p class="tip">Kontrolu piesne potvrdí ten, kto ju pridal, alebo správca.</p>{/if}
			{#if r.stav === 'edge' && r.spornyOd}<p class="tip">Ako spornú ju označil účet {clen(r.spornyOd)?.meno ?? r.spornyOd}.</p>{/if}
			{@render zla('stav')}
		</section>

		{#if r.stav !== 'done'}
			<section>
				<h3>Kto ju má</h3>
				<form method="POST" action={kam('clen')} use:enhance={posli} class="rad">
					<input type="hidden" name="key" value={r.key} />
					{#if drzi}<span class="nick" style={drzi.farba ? `--nick:${drzi.farba}` : ''}>{drzi.meno}</span>{:else}<span class="tip">Nikto</span>{/if}
					{#if r.clen}<button class="btn sm" name="nikto" value="1" data-vziat={moja || undefined} disabled={caka}>Uvoľniť</button>{/if}
					{#if !moja}<button class="btn sm" name="ja" value="1" data-vziat disabled={caka}>Vziať si</button>{/if}
				</form>
				<form method="POST" action={kam('clen')} use:enhance={posli} class="rad">
					<input type="hidden" name="key" value={r.key} />
					<select name="clen" aria-label="Komu pieseň dať">
						<option value="">Vyber člena</option>
						{#each clenovia as c}<option value={c.username} selected={c.username === r.clen}>{c.meno}</option>{/each}
					</select>
					<button class="btn sm" disabled={caka}>Priradiť</button>
				</form>
				{@render zla('clen')}
			</section>
		{/if}

		<section>
			<h3>{r.yt && r.spotifyId ? 'Zmeniť odkaz' : r.yt ? 'Doplniť Spotify' : 'Doplniť YouTube'}</h3>
			<form method="POST" action={kam('odkaz')} use:enhance={posli} class="rad">
				<input type="hidden" name="key" value={r.key} />
				<input name="odkaz" type="url" required maxlength="300" autocomplete="off" aria-label="Odkaz na YouTube alebo Spotify" placeholder="Odkaz z YouTube alebo Spotify" />
				<button class="btn sm" disabled={caka}>Uložiť</button>
			</form>
			{@render zla('odkaz')}
		</section>

		<section>
			<h3>Poznámka</h3>
			<form method="POST" action={kam('poznamka')} use:enhance={posli} class="rad">
				<input type="hidden" name="key" value={r.key} />
				<input name="poznamka" maxlength="300" autocomplete="off" aria-label="Poznámka" defaultValue={r.poznamka ?? ''} />
				<button class="btn sm" disabled={caka}>Uložiť</button>
			</form>
			{@render zla('poznamka')}
		</section>

		{#if r.piesen || r.menovci.length}
			<section>
				<h3>{r.piesen ? 'Pieseň v spevníku' : 'Rovnaký názov v spevníku'}</h3>
				<form method="POST" action={kam('spoj')} use:enhance={posli} class="menovci">
					<input type="hidden" name="key" value={r.key} />
					{#if r.piesen}<button class="btn sm" name="piesen" value="0" disabled={caka}>Je to iná pieseň, odpojiť</button>
					{:else}
						{#each r.menovci as m}
							<p><a class="lnk" href="/chords/song/{m.id}?text">{m.title}</a>{m.artist ? ` (${m.artist})` : ''} <button class="btn sm" name="piesen" value={m.id} disabled={caka}>Je to táto</button></p>
						{/each}
					{/if}
				</form>
				{@render zla('spoj')}
			</section>
		{/if}
		<p class="klavesy"><span><kbd>/</kbd> hľadať</span><span><kbd>↑</kbd> <kbd>↓</kbd> pohyb</span>{#if r.stav !== 'done'}<span><kbd>m</kbd> {moja ? 'uvoľniť' : 'vziať si'}</span>{/if}</p>
	{:else}
		<p class="tip"><a class="lnk" href="/prihlasenie?spat={encodeURIComponent(`/zoznam?p=${encodeURIComponent(r.key)}`)}">Prihlás sa</a>, ak chceš zmeniť stav, vziať si pieseň alebo doplniť odkaz.</p>
	{/if}
</div>

<style>
	.det { display: flex; flex-direction: column; gap: 14px; }
	.stitky { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
	.stitky .num { margin-left: auto; color: var(--sivy); font-size: 17px; }
	h2 { font: 800 27px/1.08 var(--display); word-spacing: .06em; }
	.kto { font-size: 15px; color: var(--sivy); line-height: 1.4; margin-top: 3px; }
	.hlavne { justify-content: center; height: 46px; }
	.tip { font-size: 14px; color: var(--sivy); line-height: 1.4; }
	.pozn { font-size: 14.5px; line-height: 1.45; background: var(--stol); border-radius: 10px; padding: 10px 12px; }
	.pozn.sporna { background: color-mix(in srgb, var(--st-edge) 10%, white); color: #6E2E2E; }
	.odkazy, .rad { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.odkazy:empty { display: none; }
	section { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--linka); padding-top: 14px; }
	h3 { font: 800 17px/1.1 var(--display); }
	.menovci { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
	.menovci p { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 14.5px; }
	.stavy { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
	.stavy button { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 10px; border: 1.5px solid var(--linka); border-radius: 9px; font-size: 14.5px; text-align: left; transition: border-color var(--pohyb); }
	.stavy button:hover:enabled { border-color: var(--sivy); }
	.stavy button[aria-pressed='true'] { border-color: var(--sc); background: color-mix(in srgb, var(--sc) 12%, white); font-weight: 700; }
	.stavy button:disabled:not([aria-pressed='true']) { color: var(--sivy); background: var(--stol); cursor: not-allowed; }
	.stavy i { width: 10px; height: 10px; border-radius: 50%; background: var(--sc); flex: none; }
	.rad input:not([type='hidden']), .rad select { flex: 1; min-width: 0; height: 38px; border: 1.5px solid var(--linka); border-radius: 9px; background: var(--papier); padding: 0 10px; font: 400 15px var(--text); color: var(--toner); }
	.rad input:focus, .rad select:focus { border-color: var(--toner); }
	.rad .btn { height: 38px; }
	iframe { width: 100%; border: 0; border-radius: 10px; display: block; }
	.yt { aspect-ratio: 16 / 9; background: #000; }
	.sp { height: 152px; }
	.log { list-style: none; font-size: 14px; color: var(--sivy); line-height: 1.5; }
	.klavesy { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13.5px; color: var(--sivy); border-top: 1px solid var(--linka); padding-top: 12px; }
	@media (max-width: 900px) {
		.klavesy { display: none; }
		.stavy button, .rad .btn, .odkazy .btn, section .btn { height: 44px; }
		.rad input:not([type='hidden']), .rad select { height: 44px; font-size: 17px; }
	}
</style>
