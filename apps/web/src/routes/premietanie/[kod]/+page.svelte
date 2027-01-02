<script lang="ts">
	import '#lib/ds/inde.css';
	// The controller of a plátno, made for a tablet held by whoever runs the words, also by a musician with a pedal:
	// during a song there is one thing to press, Ďalej. Every press of it is a tile, in the order the song is sung,
	// so a repeated refrain or bridge is there each time it comes and an interlude without words is a tile too.
	// Keys (a keyboard or a Bluetooth page-turner pedal): right, PageDown or space is Ďalej; left or PageUp is Späť;
	// B or Ctrl alone hides the words; down and up make the next or the previous song ready.
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Header from '#lib/components/Header.svelte';
	import Pozvanka from '#lib/components/Pozvanka.svelte';
	import { connect } from '#lib/premietanie.svelte.ts';
	import { samCtrl } from '#lib/samCtrl.ts';
	import { LAYOUTS, nextPos, stepAt, upcoming, type Background, type Stav } from '#lib/premietanie.ts';
	import { odkazCitania, popisCitania, type VyberCitania } from '#lib/biblia/citania.ts';
	import { citajOdkaz } from '#lib/biblia/odkaz.ts';
	import { celyRuzenec, DESIATKY, ruzenecDna, RUZENCE, type Ruzenec } from '#lib/program/ruzenec.ts';
	import type { ProgAkordy } from '#lib/akordy.ts';
	import { bez } from '#lib/program/den.ts';
	import type { NajdenyText } from '#lib/server/biblia.ts';
	import { vystupAdresa, type VystupAko, type VystupPozadie } from '#lib/vystup.ts';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const live = connect(data.kod, 'ovladac', undefined, { stav: data.stav, program: data.program });
	const stav = $derived(live.stav);
	const program = $derived(live.program);
	const pos = $derived(stav?.pos ?? { song: -1, step: -1 });
	const song = $derived(program[pos.song]);
	const onScreen = $derived(stav && !stav.blank ? stepAt(program, pos) : null);
	const then = $derived(upcoming(program, pos));
	// the tile the next press goes to, when it is in this song
	const nextStep = $derived.by(() => { const to = nextPos(program, pos); return to.song === pos.song ? to.step : -2; });

	// another program than the one the plátno is in the middle of: the people in the church would lose their words
	async function nacitaj(id: number) {
		const teraz = await fetch(`/platno/${data.kod}/stav?raz`, { cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<Stav>) : null), () => null);
		if (teraz?.outputs && teraz.pos.step >= 0 && !teraz.blank && teraz.kniha !== id && !confirm(`Na plátne sú práve slová${teraz.from ? ` z programu ${teraz.from}` : ''}. Načítať iný program?`)) return;
		if (teraz?.kniha === id && teraz.pos.step >= 0) return;
		await live.ask({ op: 'book', id });
	}
	// the page is here before its connection: that it is not open yet is said only when it takes longer than it should
	let otvara = $state(true);
	onMount(() => {
		const t = setTimeout(() => (otvara = false), 5000);
		live.open();
		// opened from a songbook's Premietať: that songbook is the program
		if (data.book) void nacitaj(data.book).then(() => goto(page.url.pathname, { replace: true, reset: false }));
		const ctrl = samCtrl(() => stav && live.blank(!stav.blank));
		return () => { clearTimeout(t); ctrl(); live.close(); };
	});
	$effect(() => {
		if (live.gone) void goto('/premietanie');
	});

	// the tile on the screen stays in view while Ďalej is pressed from a pedal
	let tiles = $state<HTMLElement>();
	$effect(() => {
		void pos.step;
		void pos.song;
		void tick().then(() => tiles?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
	});

	let pozvat = $state(false);
	let editing = $state(false);
	const reorder = (ids: number[]) => live.zive && live.ask({ op: 'queue', ids });
	const moveSong = (i: number, by: -1 | 1) => {
		const ids = stav!.queue.slice();
		[ids[i], ids[i + by]] = [ids[i + by], ids[i]];
		void reorder(ids);
	};
	const dropSong = (i: number) => reorder(stav!.queue.filter((_, k) => k !== i));

	// a song, a reading or a decade of the rosary, added right after what is on now
	type Zdroj = 'piesen' | 'biblia' | 'ruzenec';
	type Najdene = { kluc: string; t: string; s: string; op?: Record<string, unknown>; hladaj?: string };
	const ZDROJE: [Zdroj, string, string][] = [['piesen', 'Pieseň', 'názov alebo slová'], ['biblia', 'Biblia', 'Jn 3, 16 alebo slová'], ['ruzenec', 'Ruženec', 'tajomstvo']];
	let zdroj = $state<Zdroj>('piesen');
	let q = $state('');
	let found = $state.raw<Najdene[]>([]);
	let hladane = $state('');
	let asked = 0;
	const dnes = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
	const json = <T,>(url: string) => fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null), () => null);
	const desiatky = (words: string): Najdene[] => {
		const dnesny = ruzenecDna(dnes), rady = words ? [dnesny, ...(Object.keys(RUZENCE) as Ruzenec[]).filter((r) => r !== dnesny)] : [dnesny];
		return rady.flatMap(celyRuzenec).map((id) => ({ kluc: id, t: DESIATKY[id].t, s: `${RUZENCE[DESIATKY[id].ruzenec].t}, ${DESIATKY[id].n}. desiatok`, op: { modlitba: id } })).filter((x) => bez(`${x.t} ${x.s}`).includes(bez(words)));
	};
	async function najdi(words: string): Promise<Najdene[]> {
		if (zdroj === 'ruzenec') return desiatky(words);
		if (zdroj === 'biblia') {
			if (!words) return ((await json<{ citania: VyberCitania[] | null }>(`/citania.json?den=${dnes}`))?.citania ?? []).map((c) => { const p = popisCitania(c); return { kluc: `c${c.i}`, t: p.t, s: p.a, op: { odkaz: odkazCitania(dnes, c.i, false) } }; });
			const miesto = !!citajOdkaz(words);
			return ((await json<{ najdene: NajdenyText[] }>(`/biblia.json?q=${encodeURIComponent(words)}`))?.najdene ?? []).map((n) => ({ kluc: `b${n.odkaz || n.t}`, t: n.t, s: n.ukazka, ...(miesto && n.odkaz ? { op: { odkaz: `b:${n.odkaz}` } } : { hladaj: n.odkaz || `${n.t} ` }) }));
		}
		if (words.length < 2) return [];
		return ((await json<{ songs: { id: number; title: string; artist: string | null }[] }>(`/library.json?q=${encodeURIComponent(words)}&prve=6`))?.songs ?? []).slice(0, 6).map((x) => ({ kluc: `p${x.id}`, t: x.title, s: x.artist ?? '', op: { id: x.id } }));
	}
	async function search() {
		const mine = ++asked, words = q.trim(), l = await najdi(words);
		if (mine === asked) { found = l; hladane = words; }
	}
	const prepni = (na: Zdroj) => { zdroj = na; q = ''; found = []; hladane = ''; void search(); };
	async function pridaj(f: Najdene) {
		if (f.hladaj !== undefined) { q = f.hladaj; void search(); hladat?.focus(); return; }
		if (!(await live.ask({ op: 'add', ...f.op }))) return;
		prepni('piesen');
		pridane = f.t;
		if (rychlo) hladat?.focus();
	}
	// Enter adds the first one found, once what is found belongs to what is typed
	const prvy = (e: KeyboardEvent) => {
		if (e.key === 'Escape' && rychlo) rychlo = false;
		else if (e.key === 'Enter' && found.length && hladane && hladane === q.trim()) void pridaj(found[0]);
		else return;
		e.preventDefault();
	};
	// the same search beside the slides, so a song is added without leaving the one that is on
	let rychlo = $state(false);
	let pridane = $state('');
	async function rychloPridat() {
		rychlo = !rychlo;
		pridane = '';
		if (!rychlo) return;
		await tick();
		hladat?.focus();
	}

	// the key the song on now is played in, for everyone who has the chords of this plátno open
	// svelte-ignore state_referenced_locally
	let akordy = $state.raw<{ prog: number; ton: number; songs: ProgAkordy[] } | null>(data.akordy);
	let nacitava = '', overene = false;
	$effect(() => {
		const chce = stav && `${stav.prog}:${stav.ton ?? 0}`;
		// the key that came with the page can be changed since: that one is not moved from
		if (live.zive && !overene) {
			overene = true;
			if (akordy && chce !== `${akordy.prog}:${akordy.ton}`) akordy = null;
		}
		if (!chce || nacitava === chce || (akordy && chce === `${akordy.prog}:${akordy.ton}`)) return;
		nacitava = chce;
		void fetch(`/platno/${data.kod}/akordy.json`, { cache: 'no-store' }).then(async (r) => { if (r.ok) akordy = await r.json(); })
			.catch(() => { /* asked again with the next change */ }).finally(() => { if (nacitava === chce) nacitava = ''; });
	});
	const ton = $derived(akordy?.songs[pos.song]?.id === song?.id ? akordy?.songs[pos.song] : undefined);
	const transponuj = (o: number) => { if (song && live.zive) void live.ask({ op: 'ton', id: song.id, o }); };
	let hladat = $state<HTMLInputElement>();
	/** Which slide of how many: of a decade it is the bead that counts. */
	const kolky = (s: { part: number; of: number; pocet?: [number, number] }) => (s.pocet ? `${s.pocet[0]}/${s.pocet[1]}` : s.of > 1 ? `${s.part}/${s.of}` : '');

	let panel = $state(false);
	let url = $state('');
	let name = $state('');
	$effect(() => {
		if (!panel) return;
		// a file sent from here has an address of its own, which is nobody's to type
		url = stav?.look.url.startsWith('/platno/') ? '' : (stav?.look.url ?? '');
		name = stav?.name ?? '';
	});
	const setBg = (bg: Background) => live.ask({ op: 'look', bg });

	// a picture or a video from this device as the background, sent in pieces the server takes
	const PIECE = 384 * 1024;
	let uploading = $state<number | null>(null);
	let uploadError = $state('');
	async function upload(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		if (!file) return;
		uploadError = '';
		uploading = 0;
		try {
			if (!file.size) throw new Error('Súbor je prázdny.');
			for (let at = 0; at < file.size; at += PIECE) {
				const res = await fetch(`/platno/${data.kod}/pozadie?name=${encodeURIComponent(file.name)}&size=${file.size}&at=${at}`,
					{ method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file.slice(at, at + PIECE) });
				if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? 'Nahrávanie zlyhalo, skús to znova.');
				uploading = Math.round((Math.min(file.size, at + PIECE) / file.size) * 100);
			}
		} catch (err) {
			uploadError = err instanceof TypeError ? 'Bez spojenia so serverom, pozadie sa nenahralo.' : err instanceof Error ? err.message : 'Nahrávanie zlyhalo, skús to znova.';
		} finally {
			uploading = null;
			input.value = '';
		}
	}
	const BACKGROUNDS: { id: Background; label: string }[] = [{ id: 'cierna', label: 'Čierna' }, { id: 'obrazok', label: 'Obrázok' }, { id: 'video', label: 'Video' }, { id: 'kamera', label: 'Kamera' }];

	// the words for a production: one address for vMix, OBS or a computer that goes into a switcher
	let vAko = $state<VystupAko>('dole');
	let vPozadie = $state<VystupPozadie>('priehladne');
	const vystup = $derived(vystupAdresa(page.url.origin, data.kod, vAko, vPozadie));
	const V_AKO: { id: VystupAko; label: string }[] = [{ id: 'dole', label: 'Pás dole' }, { id: 'plne', label: 'Celá obrazovka' }];
	const V_POZADIE: { id: VystupPozadie; label: string; kam: string }[] = [
		{ id: 'priehladne', label: 'Priehľadné', kam: 'vMix: Add Input, Web Browser, vlož adresu. OBS: Zdroje, +, Prehliadač, vlož adresu, šírka 1920 a výška 1080. Slová idú rovno cez obraz réžie.' },
		{ id: 'cierna', label: 'Čierne', kam: 'Otvor adresu na celú obrazovku v počítači, ktorý ide do ATEM-u (HDMI alebo SDI). V ATEM-e na ten vstup Upstream Key, Luma: čierna zmizne, ostanú biele slová.' },
		{ id: 'zelena', label: 'Zelené', kam: 'Pre mix, ktorý vie len chroma key: otvor adresu na celú obrazovku a v mixe kľúčuj zelenú.' }
	];
	let skopirovane = $state(false);
	async function kopiruj() {
		try { await navigator.clipboard.writeText(vystup); } catch { return; }
		skopirovane = true;
		setTimeout(() => (skopirovane = false), 1800);
	}

	const outputs = $derived(!stav ? '' : stav.outputs === 0 ? 'Obrazovka je vypnutá' : stav.outputs === 1 ? 'Obrazovka je zapnutá' : `${stav.outputs} obrazovky sú zapnuté`);
	const short = (lines: string[]) => lines.join(' / ');

	const onkeydown = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, textarea, select') || !stav || !live.zive) return;
		if (['ArrowRight', 'PageDown', ' '].includes(e.key)) live.next();
		else if (['ArrowLeft', 'PageUp'].includes(e.key)) live.prev();
		else if (e.key === 'b' || e.key === 'B') live.blank(!stav.blank);
		else if (e.key === 'ArrowDown' && pos.song < program.length - 1) live.go({ song: pos.song + 1, step: -1 });
		else if (e.key === 'ArrowUp' && pos.song > 0) live.go({ song: pos.song - 1, step: -1 });
		else return;
		e.preventDefault();
	};
</script>

<svelte:head><title>{stav?.name ?? data.name}, premietanie, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

{#snippet pridavanie()}
	<div class="f hladat"><span id="lpr">Pridať do programu</span>
		<div class="seg tri" role="group" aria-labelledby="lpr">
			{#each ZDROJE as [id, label] (id)}<button aria-pressed={zdroj === id} onclick={() => prepni(id)}>{label}</button>{/each}
		</div>
		<input bind:this={hladat} bind:value={q} oninput={search} onkeydown={prvy} placeholder={ZDROJE.find(([id]) => id === zdroj)?.[2]} aria-label="Hľadať, čo pridať" autocomplete="off" enterkeyhint="search" />
	</div>
	{#if zdroj === 'biblia' && !hladane && found.length}<p class="note">Dnešné čítania:</p>{/if}
	{#if found.length}
		<ul class="najdene">
			{#each found as f (f.kluc)}
				<li><button onclick={() => pridaj(f)}><b>{f.t}</b>{#if f.s}<span>{f.s}</span>{/if}</button></li>
			{/each}
		</ul>
	{:else if hladane.length >= 2}<p class="note">{zdroj === 'biblia' ? 'V Biblii nič také nie je.' : zdroj === 'ruzenec' ? 'Také tajomstvo ruženec nemá.' : 'Nič také v knižnici.'}</p>{/if}
{/snippet}
{#snippet tonina()}{#if ton?.key}<span class="ton" role="group" aria-label="Tónina" inert={!live.zive}><button aria-label="O poltón nižšie" onclick={() => transponuj(-1)}>−</button><b>{ton.key}</b><button aria-label="O poltón vyššie" onclick={() => transponuj(1)}>+</button></span>{/if}{/snippet}

<Header mode="manager" />
<div class="shell ovladac">
	<aside class="program">
		<p class="kam-ist"><a class="btn sm" href="/premietanie">Všetky plátna</a> <a class="btn sm" href="/platno/{data.kod}/hudobnik">Pre hudobníkov</a></p>
		<h2>{stav?.name ?? data.name}</h2>
		<p class="when">
			<span class="mk" class:zive={!!stav?.outputs}>{outputs || 'Pripájam'}</span>
			{#if stav?.miesto}<span>{stav.zariadenie ? `Premieta ${stav.zariadenie.meno}. ` : ''}<a class="lnk" href="/miesta/{stav.miesto.id}">{stav.zariadenie ? 'Premietať z iného zariadenia' : 'Vybrať, čo tu premieta'}</a></span>{/if}
		</p>

		<label class="f zdroj"><span>Program zo spevníka</span>
			<select onchange={(e) => { const id = Number(e.currentTarget.value); e.currentTarget.value = ''; if (id) void nacitaj(id); }}>
				<option value="">{stav?.from ? `${stav.from} (načítať iný)` : 'Vyber spevník'}</option>
				{#if data.books.some((b) => b.kedy)}
					<optgroup label="Omše a chvály">{#each data.books.filter((b) => b.kedy) as b (b.id)}<option value={b.id}>{b.name}{b.kedy && !b.name.includes(b.kedy) ? `, ${b.kedy}` : ''}</option>{/each}</optgroup>
					<optgroup label="Spevníky">{#each data.books.filter((b) => !b.kedy) as b (b.id)}<option value={b.id}>{b.name}</option>{/each}</optgroup>
				{:else}{#each data.books as b (b.id)}<option value={b.id}>{b.name}</option>{/each}{/if}
			</select>
		</label>

		{#if program.length}
			<ol class="piesne" inert={!live.zive}>
				{#each program as s, i (`${i}-${s.id}`)}
					<li aria-current={i === pos.song ? 'true' : undefined}>
						<button class="ist" onclick={() => live.go({ song: i, step: -1 })}>
							<span class="n">{i + 1}</span>
							<span class="t">{s.title}{#if s.artist}<span class="s">{s.artist}</span>{/if}</span>
						</button>
						{#if editing}
							<button class="btn sm" disabled={i === 0} onclick={() => moveSong(i, -1)} aria-label="Posunúť {s.title} vyššie">↑</button>
							<button class="btn sm" disabled={i === program.length - 1} onclick={() => moveSong(i, 1)} aria-label="Posunúť {s.title} nižšie">↓</button>
							<button class="btn sm" onclick={() => dropSong(i)} aria-label="Vyradiť {s.title} z programu">×</button>
						{/if}
					</li>
				{/each}
			</ol>
			<button class="btn sm" aria-pressed={editing} onclick={() => (editing = !editing)}>{editing ? 'Hotovo' : 'Zmeniť poradie'}</button>
		{:else if stav}
			<p class="note">Program je prázdny. Vyber spevník, alebo pridaj pieseň.</p>
		{/if}

		{#if !rychlo}{@render pridavanie()}{/if}
		{#if live.error}<p class="err" role="alert">{live.error}</p>{/if}
	</aside>

	<main>
		{#if program.length > 1}
			<!-- on a phone the program is under the song: its numbers are here, so another song is one tap away -->
			<div class="cisla" role="group" aria-label="Piesne" inert={!live.zive}>
				{#each program as s, i (`${i}-${s.id}`)}<button aria-current={i === pos.song ? 'true' : undefined} aria-label="{i + 1}. {s.title}" onclick={() => live.go({ song: i, step: -1 })}>{i + 1}</button>{/each}
			</div>
		{/if}
		{#if song}
			<div class="hore">
				<div>
					<h1>{song.title}</h1>
					<p class="when">{song.artist ?? 'bez interpreta'}{#if song.drafted}, slajdy sú návrh z textu piesne{/if}</p>
				</div>
				<div class="nast">
					{@render tonina()}
					<button class="btn" aria-expanded={rychlo} aria-controls="rychlo" onclick={rychloPridat}>Pridať pieseň</button>
					{#if stav?.hra}<button class="btn" onclick={() => (pozvat = true)}>QR kód na akordy</button>{/if}
					{#if song.id > 0}<a class="btn" href="/lyrics/song/{song.id}/slajdy?spat={encodeURIComponent(page.url.pathname)}">Upraviť slajdy</a>{/if}
					<button class="btn" aria-expanded={panel} aria-controls="vzhlad" onclick={() => (panel = !panel)}>Vzhľad a obrazovky</button>
				</div>
			</div>
			{#if rychlo}
				<div class="rychlo" id="rychlo">
					{@render pridavanie()}
					<p class="note" role="status">{pridane ? `Pridané hneď za túto pieseň: ${pridane}` : 'Enter pridá prvú nájdenú hneď za túto pieseň.'}</p>
				</div>
			{/if}
			{#each song.problems as p}<p class="err">{p}</p>{/each}
			<p class="kde" class:bezne={!stav?.blank && !!onScreen?.lines.length} role="status">
				{#if stav?.blank}Slová sú skryté, na plátne je len pozadie.
				{:else if pos.step < 0}Pieseň je pripravená, na plátne nie sú slová.
				{:else if pos.step >= song.steps.length}Koniec piesne, na plátne nie sú slová.
				{:else if onScreen && !onScreen.lines.length}{onScreen.label}: hrá sa bez slov, na plátne je len pozadie.
				{:else}Na plátne je {pos.step + 1}. z {song.steps.length}.{/if}
			</p>
		{:else}
			<div class="hore">
				<div><h1>{stav?.name ?? data.name}</h1><p class="when">Zatiaľ bez programu</p></div>
				<div class="nast"><button class="btn" aria-expanded={panel} aria-controls="vzhlad" onclick={() => (panel = !panel)}>Vzhľad a obrazovky</button></div>
			</div>
		{/if}

		{#if panel && stav}
			<section class="vzhlad" id="vzhlad">
				<h3>Pozadie</h3>
				<div class="seg" role="group" aria-label="Pozadie">
					{#each BACKGROUNDS as b (b.id)}
						<button aria-pressed={stav.look.bg === b.id} disabled={(b.id === 'obrazok' || b.id === 'video') && !stav.look.url} onclick={() => setBg(b.id)}>{b.label}</button>
					{/each}
				</div>
				<form class="adresa" onsubmit={(e) => { e.preventDefault(); void live.ask({ op: 'look', url }); }}>
					<label class="f"><span>Adresa obrázka alebo videa</span>
						<input bind:value={url} placeholder="https://…/pozadie.mp4" inputmode="url" autocomplete="off" />
					</label>
					<button class="btn">Použiť</button>
				</form>
				<label class="f"><span>Obrázok alebo video z tohto zariadenia</span>
					<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime" onchange={upload} disabled={uploading !== null} />
				</label>
				{#if uploading !== null}<p class="note" role="status">Nahrávam pozadie, {uploading} %</p>{/if}
				{#if uploadError}<p class="err" role="alert">{uploadError}</p>{/if}
				<p class="note">Video ide v slučke a bez zvuku, najviac 200 MB. Kamera je tá, ktorá je zapojená do počítača pri plátne.</p>
				<label class="posuv"><span>Stmavenie pozadia <b class="num">{stav.look.tma} %</b></span>
					<input type="range" min="0" max="80" step="5" value={stav.look.tma} onchange={(e) => live.ask({ op: 'look', tma: Number(e.currentTarget.value) })} />
				</label>
				<label class="posuv"><span>Veľkosť písma <b class="num">{stav.look.pismo} %</b></span>
					<input type="range" min="60" max="100" step="5" value={stav.look.pismo} onchange={(e) => live.ask({ op: 'look', pismo: Number(e.currentTarget.value) })} />
				</label>

				<h3>Obrazovky</h3>
				<p class="note">Ďalšia obrazovka toho istého plátna: otvor na nej <b>{data.host}/platno/{data.kod}</b>. Rozloženie si každá obrazovka volí sama klávesom.</p>
				<ul class="rozlozenia">
					{#each LAYOUTS as l, i (l.id)}<li><kbd>{i + 1}</kbd><b>{l.label}</b><span>{l.hint}</span></li>{/each}
				</ul>

				<h3>Do produkcie</h3>
				<p class="note">Slová bez pozadia pre vMix, OBS alebo počítač do ATEM-u. Ide s plátnom: Ďalej tu posunie aj ju.</p>
				<div class="seg dva" role="group" aria-label="Rozloženie výstupu">
					{#each V_AKO as a (a.id)}<button aria-pressed={vAko === a.id} onclick={() => (vAko = a.id)}>{a.label}</button>{/each}
				</div>
				<div class="seg tri" role="group" aria-label="Pozadie výstupu">
					{#each V_POZADIE as b (b.id)}<button aria-pressed={vPozadie === b.id} onclick={() => (vPozadie = b.id)}>{b.label}</button>{/each}
				</div>
				<!-- what the production gets, live: the output itself, over a pattern that shows what is transparent -->
				<div class="nahlad"><iframe src={vystup} title="Náhľad výstupu do produkcie" tabindex="-1"></iframe></div>
				<div class="adresa">
					<input readonly value={vystup} aria-label="Adresa výstupu do produkcie" onfocus={(e) => e.currentTarget.select()} />
					<button class="btn pri" onclick={kopiruj}>{skopirovane ? 'Skopírované' : 'Kopírovať'}</button>
				</div>
				<p class="note">{V_POZADIE.find((b) => b.id === vPozadie)?.kam}</p>

				<h3>Plátno</h3>
				<form class="adresa" onsubmit={(e) => { e.preventDefault(); void live.ask({ op: 'name', name }); }}>
					<label class="f"><span>Meno plátna</span><input bind:value={name} maxlength="60" /></label>
					<button class="btn">Premenovať</button>
				</form>
				{#if data.own}
					<form method="POST" action="?/pustit" use:enhance={({ cancel }) => { if (!confirm(`Pustiť plátno „${stav.name}“? Obrazovka ukáže nový kód a jej program sa zabudne.`)) cancel(); }}>
						<button class="btn del">Pustiť plátno</button>
					</form>
				{:else}
					<p class="note">{stav.miesto ? 'Toto plátno patrí miestu a ostáva mu.' : 'Pustiť plátno môže ten, kto ho pridal.'}</p>
				{/if}
			</section>
		{/if}

		{#if song}
			<ol class="slajdy" inert={!live.zive} class:vela={song.steps.length > 20} style:--stlpce={song.steps.length <= 12 ? 3 : song.steps.length <= 20 ? 4 : 5} bind:this={tiles}>
				{#each song.steps as s, i (i)}
					<li>
						<button class="slajd" class:bez={!s.lines.length} class:dalej={i === nextStep} aria-current={i === pos.step ? 'true' : undefined}
							onclick={() => live.go({ song: pos.song, step: i })}>
							<span class="lab"><b>{s.label}</b>{#if kolky(s)}<span class="num">{kolky(s)}</span>{/if}{#if i === pos.step}<em>{stav?.blank ? 'skryté' : 'na plátne'}</em>{:else if i === nextStep}<em>ďalej</em>{/if}</span>
							{#if s.lines.length}<span class="riadky">{#each s.lines as l, r}<span class:lud={s.lud?.includes(r)}>{l}</span>{/each}</span>
							{:else}<span class="riadky">bez slov{#if s.note}, {s.note}{/if}</span>{/if}
						</button>
					</li>
				{:else}
					<li class="note">Táto pieseň nemá čo premietať.</li>
				{/each}
			</ol>
		{/if}
	</main>
</div>

{#if stav?.hra}<Pozvanka hra={stav.hra} bind:open={pozvat} />{/if}
{#if stav}
	<div class="lista">
		{#if live.zive ? !live.online : !otvara}<p class="err bezsiete" role="status">{live.zive ? 'Bez spojenia so serverom, skúšam znova. Čo stlačíš, pošlem po návrate.' : 'Pripájam sa na plátno.'}</p>{/if}
		<button class="btn spat" onclick={live.prev} inert={!live.zive}>Späť</button>
		<button class="btn" aria-pressed={stav.blank} onclick={() => live.blank(!stav.blank)} inert={!live.zive}>{stav.blank ? 'Ukázať slová' : 'Skryť slová'}</button>
		<button class="btn pri dalej" onclick={live.next} disabled={!program.length} inert={!live.zive}>
			<b>Ďalej</b>
			<span>
				{#if then.step}{then.step.label} {kolky(then.step)}: {then.step.lines.length ? short(then.step.lines) : `bez slov${then.step.note ? ', ' + then.step.note : ''}`}
				{:else if then.song}pieseň {then.song.title}
				{:else if then.end}koniec piesne
				{:else}koniec programu{/if}
			</span>
		</button>
	</div>
{/if}

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.ovladac{padding-bottom:110px}
	.program{display:flex;flex-direction:column;gap:12px}
	.program > .btn{align-self:flex-start}
	.kam-ist{display:flex;flex-wrap:wrap;gap:8px}
	.program .when{display:flex;flex-direction:column;gap:6px;margin:0}
	.mk{align-self:flex-start;border:1.5px dashed var(--linka);border-radius:9px;padding:4px 9px;font-size:14px;color:var(--sivy)}
	.mk.zive{border-style:solid;border-color:var(--toner);color:var(--toner);font-weight:700}
	select{height:44px;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier);padding:0 10px;font:400 15.5px var(--text);color:var(--toner);width:100%}
	.piesne{list-style:none;display:flex;flex-direction:column;gap:2px;max-height:46vh;overflow:auto}
	.piesne li{display:flex;align-items:center;gap:4px;border-radius:10px}
	.piesne li[aria-current]{background:var(--papier);box-shadow:0 0 0 1.5px var(--linka)}
	.ist{flex:1;min-width:0;display:grid;grid-template-columns:34px 1fr;align-items:center;gap:6px;min-height:48px;padding:6px 8px;border:0;background:none;text-align:left;border-radius:10px;cursor:pointer;color:var(--toner);font:400 16px/1.25 var(--text)}
	.ist:hover{background:rgba(255,255,255,.55)}
	.ist .n{font:800 26px/1 var(--cisla);color:var(--sivy)}
	li[aria-current] .ist .n{color:var(--toner)}
	li[aria-current] .ist .t{font-weight:700}
	.ist .s{display:block;font-size:13.5px;font-weight:400;color:var(--sivy)}
	.piesne .btn{width:34px;padding:0;justify-content:center;flex:none}
	.program > .btn[aria-pressed=true]{border-color:var(--toner)}
	.najdene{list-style:none;display:flex;flex-direction:column;gap:4px}
	.najdene button{width:100%;text-align:left;background:var(--papier);border:1px solid var(--linka);border-radius:10px;padding:8px 10px;min-height:44px;cursor:pointer;font:400 15px/1.25 var(--text);color:var(--toner)}
	.najdene button:hover{border-color:var(--sivy)}
	.najdene span{display:block;font-size:13.5px;color:var(--sivy)}
	.najdene{max-height:44vh;overflow:auto}
	.hladat .seg button{height:38px;font-size:14.5px}
	.program .note{margin:0}
	.rychlo{display:flex;flex-direction:column;gap:10px;margin-top:14px;padding:14px;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier)}
	.rychlo .note{margin:0}
	.ton{display:inline-flex;align-items:center;height:48px;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier);overflow:hidden}
	.ton button{width:46px;height:100%;border:0;background:none;color:var(--toner);font:700 22px/1 var(--text);cursor:pointer}
	.ton button:hover{background:var(--stol)}
	.ton b{min-width:44px;text-align:center;font:800 19px/1 var(--display)}

	.hore{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap}
	.hore > div:first-child{flex:1;min-width:220px}
	.nast{display:flex;flex-wrap:wrap;gap:10px}
	.cisla{display:none}
	.hore h1{font:800 38px/1 var(--display);letter-spacing:-.01em}
	.hore .when{font-size:14.5px;color:var(--sivy);margin:6px 0 0}
	.hore .btn{height:48px}
	.hore .btn[aria-expanded=true]{border-color:var(--toner)}
	.kde{font-size:15.5px;margin:14px 0 12px;min-height:1.4em}

	/* every press of Ďalej is a tile; the one on the screen is toner, as a picked choice on paper is */
	.slajdy{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
	.slajd{width:100%;height:100%;min-height:118px;display:flex;flex-direction:column;gap:8px;text-align:left;background:var(--papier);border:1px solid var(--linka);border-radius:10px;
		padding:10px 12px 12px;cursor:pointer;color:var(--toner);font:400 15px/1.3 var(--text);transition:border-color var(--pohyb),background var(--pohyb)}
	.slajd:hover{border-color:var(--sivy)}
	/* the tile kept in view stops clear of the header above and of the bar with Ďalej below */
	.slajd{scroll-margin:78px 0 104px;-webkit-tap-highlight-color:transparent}
	/* before the connection a press does nothing; it is shown only when that takes longer than a moment */
	[inert]{animation:caka 0s 1s forwards}
	@keyframes caka{to{opacity:.5}}
	.slajd .lab{display:flex;align-items:baseline;gap:8px}
	.slajd .lab b{font:800 30px/1 var(--cisla)}
	.slajd .lab .num{font-size:15px;color:var(--sivy)}
	.slajd .lab em{margin-left:auto;font-style:normal;font-size:13px;font-weight:700}
	.slajd .riadky{display:flex;flex-direction:column}
	/* what the people say is bold here, as it stands out on the plátno */
	.slajd .riadky .lud{font-weight:700}
	.slajd.bez{border-style:dashed;background:none}
	.slajd.bez .riadky{color:var(--sivy)}
	.slajd.dalej{box-shadow:inset 0 0 0 2px var(--toner)}
	.slajd[aria-current]{background:var(--toner);border-color:var(--toner);border-style:solid;color:var(--papier)}
	.slajd[aria-current] .num,.slajd[aria-current].bez .riadky{color:#C9CED2}

	.vzhlad{background:var(--papier);border:1px solid var(--linka);padding:16px;margin:0 0 16px;max-width:640px;display:flex;flex-direction:column;gap:10px}
	.vzhlad h3{font:800 21px/1.1 var(--display);margin-top:8px}
	.vzhlad h3:first-child{margin-top:0}
	.vzhlad .note{margin:0}
	.seg{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;border:1.5px solid var(--linka);border-radius:10px;padding:3px}
	.seg button{height:42px;border:0;background:none;border-radius:7px;font:400 15.5px var(--text);color:var(--toner);cursor:pointer}
	.seg button:hover{background:var(--stol)}
	.seg button[aria-pressed=true]{background:var(--toner);color:var(--papier);font-weight:700}
	.seg button:disabled{color:var(--sivy);cursor:not-allowed;background:none}
	.seg.dva{grid-template-columns:repeat(2,1fr)}
	.seg.tri{grid-template-columns:repeat(3,1fr)}
	.nahlad{aspect-ratio:16/9;border:1px solid var(--linka);border-radius:10px;overflow:hidden;
		background:repeating-conic-gradient(#D5DBDE 0 25%,#F2F4F5 0 50%) 0 0/20px 20px}
	.nahlad iframe{display:block;width:100%;height:100%;border:0;pointer-events:none}
	.adresa > input{height:48px;min-width:0;border:1.5px solid var(--linka);border-radius:10px;background:var(--papier);padding:0 12px;font:400 14.5px var(--mono);color:var(--toner)}
	.adresa{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:end}
	.adresa .btn{height:48px}
	.vzhlad input[type=file]{height:auto;padding:9px 10px;font:400 15px var(--text)}
	.posuv{display:flex;flex-direction:column;gap:4px;font-size:14px;font-weight:700}
	.posuv b{font-size:16px;margin-left:6px}
	.posuv input{accent-color:var(--toner);height:32px}
	.rozlozenia{list-style:none;display:flex;flex-direction:column;gap:6px;font-size:15px}
	.rozlozenia li{display:grid;grid-template-columns:34px 110px 1fr;align-items:center}
	.rozlozenia span{color:var(--sivy)}
	:global(.ps) .btn.del{color:var(--chyba);align-self:flex-start}

	.lista{position:fixed;left:0;right:0;bottom:0;z-index:4;display:grid;grid-template-columns:minmax(96px,150px) minmax(120px,190px) minmax(0,1fr);gap:10px;
		padding:10px 24px calc(10px + env(safe-area-inset-bottom));background:var(--stol);border-top:1px solid var(--linka)}
	:global(.ps) .lista .btn{height:68px;justify-content:center;font-size:17px}
	:global(.ps) .lista .btn[aria-pressed=true]{border-color:var(--toner);font-weight:700}
	/* a phone's own blue flash over the whole button on every press is replaced by a quiet one */
	:global(.ps) .lista .btn{-webkit-tap-highlight-color:transparent}
	:global(.ps) .lista .btn:active{border-color:var(--toner)}
	:global(.ps) .lista .dalej:active{background:#2B3138}
	:global(.ps) .lista .dalej{justify-content:flex-start;gap:16px;padding:0 22px;min-width:0}
	.lista .bezsiete{grid-column:1 / -1;margin:0;font-size:14.5px}
	.lista .dalej b{font:800 30px/1 var(--display)}
	.lista .dalej span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;font-weight:400;color:#C9CED2}
	@media (max-width:900px){
		.ovladac{grid-template-columns:minmax(0,1fr)}
		/* on a phone the song being sung comes first, the program is under it */
		.ovladac main{order:-1}
		.piesne{max-height:none}
		.lista{grid-template-columns:1fr 1fr;padding:8px 12px calc(8px + env(safe-area-inset-bottom))}
		:global(.ps) .lista .dalej{grid-column:1 / -1}
		.ovladac{padding-bottom:170px}
		.slajd{scroll-margin-bottom:178px}
		.hore h1{font-size:30px}
	}
	/* a phone: the whole song in small squares above Ďalej, nothing to scroll; what is not pressed during a song goes under them */
	@media (max-width:600px){
		.ovladac main{display:flex;flex-direction:column}
		.hore{display:contents}
		.hore > div:first-child{flex:none;min-width:0}
		.hore h1{font-size:26px;margin-bottom:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
		.hore .when{display:none}
		.cisla{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:5px;margin-bottom:12px}
		.cisla button{height:40px;border:1px solid var(--linka);border-radius:9px;background:var(--papier);color:var(--toner);font:800 21px/1 var(--cisla);cursor:pointer;-webkit-tap-highlight-color:transparent}
		.cisla button[aria-current]{background:var(--toner);border-color:var(--toner);color:var(--papier)}
		.kde{font-size:14px;margin:4px 0 8px}
		.kde.bezne{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
		.slajdy{grid-template-columns:repeat(var(--stlpce),minmax(0,1fr));gap:6px}
		.slajd{min-height:66px;padding:6px 7px;gap:3px;font-size:12.5px;line-height:1.2;overflow:hidden}
		.slajd .lab{gap:5px}
		.slajd .lab b{font-size:25px;white-space:nowrap}
		.slajd .lab .num{font-size:12.5px}
		/* the fill and the frame say it here, the words stay for whoever listens to the page */
		.slajd .lab em{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
		.slajd .riadky{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
		.slajd .riadky span::after{content:' '}
		.slajdy.vela .slajd{min-height:54px}
		.slajdy.vela .riadky{-webkit-line-clamp:1;line-clamp:1}
		.nast,.vzhlad{order:1;margin-top:18px}
		:global(.ps) .lista .btn{height:48px}
		:global(.ps) .lista .dalej{height:62px}
		.ovladac{padding-bottom:150px}
	}
</style>
