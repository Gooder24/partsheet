<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import '#lib/ds/program.css';
	import Search from '~icons/iconoven/search';
	import Close from '~icons/iconoven/close';
	import Plus from '~icons/iconoven/plus';
	import Undo from '~icons/iconoven/undo';
	import jks from '#lib/program/jks.json' with { type: 'json' };
	import { bez, datum, denTyzdna, FARBY, kbs, klucDna, menoDna, najdiDen, oDni, pravidla } from '#lib/program/den.ts';
	import { miesta, zakaz, type Kniha } from '#lib/program/navrh.ts';
	import { MODLITBY } from '#lib/program/modlitby.ts';
	import { BEZ_ZMENY, bezRiadka, daj, dalsia, kdeJe, moznosti, najdiPiesen, otvor, podrz, pridaj, pripravHladanie, riadky, zmenene, type Uprava } from '#lib/program/uprava.ts';
	import { DLZKY, suhrn, TEMY, TYPY, type Den, type Druh, type Jks, type Minuly, type Piesen, type Polozka, type Typ, type Zadanie } from '#lib/program/typy.ts';
	import { later } from '#lib/rows.ts';
	import Modlitba from './Modlitba.svelte';
	import KdeAKto from './KdeAKto.svelte';
	import type { Vyber } from '#lib/spolocenstva.ts';

	// program: the saved one being changed, nothing for a new one. action: the form action that saves it.
	// kde: whose it is and where it is sung; stary: an old one that may stay without a community
	// children: what stands under the save bar (taking the programme off)
	type Ulozeny = { typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string; meno: string; polozky: Polozka[] };
	let { dnes, dni, minule, piesne, program = null, error = null, cancel, action, kde, stary = false, children }: {
		dnes: string; dni: Den[]; minule: Minuly[]; piesne: Piesen[]; program?: Ulozeny | null; error?: string | null; cancel: string; action?: string; kde: Vyber; stary?: boolean; children?: Snippet } = $props();

	const kniha = $derived<Kniha>({ piesne, jks: jks as Jks[], minule });
	const start = untrack(() => program);
	const vPoli = (x: Den) => (x.vecer ? x.nazov : datum(x.d));
	let typ = $state<Typ>(start?.typ ?? 'omsa');
	let den = $state.raw<Den>(start?.den ?? untrack(() => najdiDen('nedeľa', dni, dnes).dni[0]));
	let druh = $state<Druh>(start?.druh ?? 'mladeznicke');
	let dlzka = $state(start?.dlzka ?? 60);
	let tema = $state(start?.tema ?? '');
	let meno = $state(start?.meno ?? '');
	onMount(() => later(() => pripravHladanie(kniha)));
	const z = $derived<Zadanie>({ typ, den, druh, dlzka, tema });
	let u = $state.raw<Uprava>(start ? untrack(() => otvor(kniha, z, start.polozky)) : BEZ_ZMENY);
	const pr = $derived(pravidla(den));
	const neslavi = $derived(typ === 'omsa' && !pr.omsa);
	const l = $derived(neslavi ? [] : riadky(kniha, z, u, start?.polozky));
	const vynechane = $derived(neslavi ? [] : miesta(z).filter((m) => u.vynechane.has(m.miesto)));
	const nepotvrdene = $derived(l.filter((x) => x.pocitac));
	// back from the tab where someone said where a song fits: the proposal takes it in
	let pozri = false;
	const jeMoja = (id?: number) => piesne.some((p) => p.id === id && p.moja);

	// ---- what changes the whole proposal can be taken back ----
	type Stav = { typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string; u: Uprava };
	let spat = $state.raw<Stav | null>(null);
	let sprava = $state('');
	const teraz = (): Stav => ({ typ, den, druh, dlzka, tema, u });
	function odznova(zmena: () => void, veta = 'Program je navrhnutý odznova.') {
		spat = zmenene(u) ? teraz() : null;
		sprava = spat ? veta : '';
		vyber = null;
		u = BEZ_ZMENY;
		zmena();
	}
	function vrat() {
		if (!spat) return;
		({ typ, den, druh, dlzka, tema, u } = spat);
		q = vPoli(den);
		spat = null;
		sprava = '';
	}

	// ---- the day ----
	let q = $state(vPoli(untrack(() => den)));
	let otvorene = $state(false);
	let nai = $state(0);
	const dniOk = $derived(otvorene ? najdiDen(q, dni, dnes) : { dni: [] });
	let poleDna: HTMLInputElement;
	function nastavDen(x: Den) {
		otvorene = false;
		q = vPoli(x);
		if (klucDna(x) === klucDna(den)) return;
		// what the person picked stays, except what that day forbids
		const von = [...u.rucne].flatMap(([m, v]) => { const p = piesne.find((y) => y.id === v.id), preco = p ? zakaz(p, x) : ''; return preco ? [{ m, veta: `${p!.title} (${preco})` }] : []; });
		spat = von.length ? teraz() : null;
		sprava = von.length ? `Z programu vypadlo: ${von.map((y) => y.veta).join(', ')}.` : '';
		u = { ...u, rucne: new Map([...u.rucne].filter(([m]) => !von.some((y) => y.m === m))), navrhnute: new Map() };
		vyber = null;
		den = x;
	}
	// leaving the field takes the day it offers, so the text in it never says another day than the programme
	const hotovoDen = () => {
		if (!otvorene) return;
		const x = dniOk.dni[nai];
		if (x) nastavDen(x);
		else { otvorene = false; q = vPoli(den); }
	};
	function klavesDna(e: KeyboardEvent) {
		const n = dniOk.dni.length;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!otvorene) { otvorene = true; nai = 0; }
			else if (n) nai = (nai + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (!otvorene) return void naRiadok();
			if (!n) return;
			hotovoDen();
			if (!neslavi) naRiadok();
		} else if (e.key === 'Escape' && otvorene) {
			otvorene = false;
			q = vPoli(den);
		}
	}
	// a Mass on the eve of a Sunday or of a holy day already has the next day's texts
	const predvecer = $derived.by(() => {
		if (typ !== 'omsa' || neslavi || den.vecer || dni.some((x) => x.d === den.d && x.vecer)) return null;
		const dalsi = dni[dni.findIndex((x) => klucDna(x) === klucDna(den)) + 1];
		return dalsi && (denTyzdna(den.d) === 'sobota' || (dalsi.prikazany && den.stupen !== 'SUNDAY')) ? dalsi : null;
	});
	const vRoku = (id: string) => dni.find((x) => x.id === id && x.d.slice(0, 4) === den.d.slice(0, 4));
	const citania = $derived(den.citania ? [...den.citania.c.slice(0, 1), den.citania.z, ...den.citania.c.slice(1), den.citania.e].filter(Boolean) : []);

	// ---- the rows ----
	let riadok = $state('');
	const akt = $derived(l.some((x) => x.miesto === riadok) ? riadok : (l.find((x) => x.mozno) ?? l[0])?.miesto);
	let zoznam = $state<HTMLElement>();
	async function naRiadok(m = akt) {
		riadok = m ?? '';
		await tick();
		const el = zoznam?.querySelector<HTMLElement>(`[data-m="${riadok}"]`);
		el?.focus({ preventScroll: true });
		el?.scrollIntoView({ block: 'nearest' });
	}
	function ina(m: string) {
		const v = dalsia(kniha, z, l, m);
		spat = null;
		sprava = v ? '' : 'Inú vhodnú pieseň na toto miesto spevník nemá. Cez Vybrať dáš hocijakú.';
		vyber = null;
		if (v) u = podrz(daj(kniha, u, m, v.id), l);
		naRiadok(m);
	}
	function vynechaj(m: string) {
		const i = l.findIndex((x) => x.miesto === m), pred = l[i - 1]?.miesto ?? '';
		spat = null;
		sprava = '';
		u = podrz({ ...bezRiadka(u, m, pred), vynechane: u.pridane.some((p) => p.miesto === m) ? u.vynechane : new Set(u.vynechane).add(m) }, l);
		vyber = null;
		naRiadok((l[i] ?? l[i - 1])?.miesto);
	}
	const vratMiesto = (m: string) => { spat = null; sprava = ''; u = podrz({ ...u, vynechane: new Set([...u.vynechane].filter((x) => x !== m)) }, l); naRiadok(m); };

	// ---- the picker: another song for a row, or a line to add under it ----
	let vyber = $state<{ miesto: string; co: 'piesen' | 'modlitba'; pridat: boolean } | null>(null);
	let vq = $state('');
	let vi = $state(0);
	const kamPiesen = $derived(vyber?.co === 'piesen' && !vyber.pridat ? vyber.miesto : null);
	// the best ones for the place do not change with what is typed
	const vhodne = $derived(kamPiesen ? moznosti(kniha, z, l, kamPiesen) : []);
	const piesneOk = $derived(vyber?.co === 'piesen' ? najdiPiesen(kniha, z, l, kamPiesen, vq, vhodne) : []);
	const modlitbyOk = $derived(vyber?.co === 'modlitba' ? Object.entries(MODLITBY).filter(([, m]) => bez(`${m.t} ${m.text}`).includes(bez(vq))) : []);
	const naVyber = $derived(vyber?.co === 'modlitba' ? modlitbyOk.length : piesneOk.length);
	async function otvorVyber(miesto: string, co: 'piesen' | 'modlitba' = 'piesen', pridat = false) {
		vyber = { miesto, co, pridat };
		riadok = miesto;
		vq = '';
		vi = 0;
		await tick();
		const pole = zoznam?.querySelector<HTMLInputElement>('.vyberac input');
		pole?.focus({ preventScroll: true });
		pole?.closest('.vyberac')?.scrollIntoView({ block: 'nearest' });
	}
	function vezmi(i: number) {
		if (!vyber) return;
		const { miesto, co, pridat } = vyber, id = piesneOk[i]?.k.id, modlitba = modlitbyOk[i]?.[0];
		if (co === 'modlitba' ? !modlitba : !id) return;
		const kam = pridat ? `pridane${Math.max(0, ...u.pridane.map((p) => Number(p.miesto.slice(7)) || 0)) + 1}` : miesto;
		// a song that stood elsewhere moves here, and that can be taken back
		const bola = id && kdeJe(kniha, l, id, kam);
		spat = bola ? teraz() : null;
		sprava = !bola ? '' : bola.miesto.startsWith('pridane') ? 'Pieseň sa presunula z pridaného riadka, ten je preč.' : `Pieseň sa presunula z miesta ${bola.nazov}, to dostalo nový návrh.`;
		vyber = null;
		u = podrz(pridat ? pridaj(kniha, u, { miesto: kam, po: miesto, ...(co === 'modlitba' ? { modlitba } : { id }) }) : daj(kniha, u, kam, id!), l);
		naRiadok(kam);
	}
	async function klavesVyberu(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (naVyber) vi = (vi + (e.key === 'ArrowDown' ? 1 : -1) + naVyber) % naVyber;
			await tick();
			zoznam?.querySelector(`#v${vi}`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter') { e.preventDefault(); vezmi(vi); }
		else if (e.key === 'Escape') { e.preventDefault(); const m = vyber?.miesto; vyber = null; naRiadok(m); }
		e.stopPropagation();
		if ((e.ctrlKey || e.metaKey) && e.key === 's') klaves(e);
	}
	function klavesRiadka(e: KeyboardEvent, x: Polozka) {
		if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
		const i = l.findIndex((y) => y.miesto === x.miesto);
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); vyber = null; const k = l[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (k) naRiadok(k.miesto); }
		else if (e.key === ' ') { e.preventDefault(); if (x.mozno) ina(x.miesto); }
		else if (e.key === 'Enter') { e.preventDefault(); if (x.mozno) otvorVyber(x.miesto); }
		else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); vynechaj(x.miesto); }
		else if (e.key === 'Escape') vyber = null;
	}

	// ---- saving ----
	let formular: HTMLFormElement;
	let uklada = $state(false);
	let odstranuje = $state(false);
	// a new programme is worth a question once a person touched it, a saved one as soon as it is not what was saved
	const zmeneny = $derived(!!program || zmenene(u) || !!meno);
	const obsah = $derived(JSON.stringify({ typ, den: klucDna(den), druh, dlzka, tema, meno, polozky: l.map(({ miesto, nazov, druh, id, modlitba, t, a, k, pk, min }) => ({ miesto, nazov, druh, id, modlitba, t, a, k, pk, min })) }));
	const naZaciatku = untrack(() => obsah);
	const neulozene = $derived(zmeneny && obsah !== naZaciatku && !uklada && !odstranuje);
	// a link in the app or Back asks here, closing the tab asks by itself (beforeunload below)
	beforeNavigate((kam) => { if (neulozene && kam.type !== 'leave' && !confirm('Program nie je uložený. Odísť a zahodiť ho?')) kam.cancel(); });
	function klaves(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) { e.preventDefault(); if (!neslavi && !uklada) formular.requestSubmit(); }
	}
	// arrows walk a group of choices, as in any other one
	function sipky<T>(e: KeyboardEvent, hodnoty: readonly T[], teraz: T, daj: (x: T) => void) {
		const o = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0, skupina = e.currentTarget as HTMLElement;
		if (!o) return;
		e.preventDefault();
		daj(hodnoty[(hodnoty.indexOf(teraz) + o + hodnoty.length) % hodnoty.length]);
		tick().then(() => skupina.querySelector<HTMLElement>('[aria-checked=true]')?.focus());
	}
	const TYPY_L = Object.keys(TYPY) as Typ[], DRUHY: [Druh, string][] = [['mladeznicke', 'Mládežnícke'], ['liturgicke', 'Liturgické']];
	const nastavTyp = (t: Typ) => { if (t !== typ) odznova(() => { typ = t; if (DLZKY[t].length && !DLZKY[t].includes(dlzka)) dlzka = 60; }); };
	const nastavDruh = (d: Druh) => { if (d !== druh) odznova(() => (druh = d)); };
	// a phone would open its keyboard over the programme
	onMount(() => { if (!program && matchMedia('(hover: hover)').matches) poleDna.focus(); });
</script>

<svelte:window onkeydown={klaves} onbeforeunload={(e) => { if (neulozene) e.preventDefault(); }} />
<svelte:document onvisibilitychange={() => { if (pozri && document.visibilityState === 'visible') { pozri = false; void invalidateAll(); } }} />

<div class="shell">
	<aside class="zadanie">
		<h2>{program ? 'Upraviť program' : 'Nová omša alebo chvály'}</h2>
		<p class="when">Povedz čo a kedy, zvyšok sa navrhne sám.</p>
		<ul class="list flat typy" role="radiogroup" aria-label="Druh programu" onkeydown={(e) => sipky(e, TYPY_L, typ, nastavTyp)}>
			{#each TYPY_L as t}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_to_interactive_role (the group listens) -->
				<li role="radio" tabindex={t === typ ? 0 : -1} aria-checked={t === typ} aria-current={t === typ ? 'true' : undefined} onclick={() => nastavTyp(t)}><span class="t">{TYPY[t]}</span><span class="c"></span></li>
			{/each}
		</ul>
		<div class="f kedy" onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hotovoDen(); }}>
			<label for="den">Deň alebo sviatok</label>
			<input id="den" bind:this={poleDna} bind:value={q} placeholder="20. 12. alebo Turíce" autocomplete="off" role="combobox" aria-expanded={otvorene} aria-controls="dni" aria-activedescendant={otvorene && dniOk.dni.length ? `d${nai}` : undefined}
				onfocus={(e) => e.currentTarget.select()} oninput={() => { otvorene = true; nai = 0; }} onkeydown={klavesDna} />
			{#if otvorene && q.trim()}
				<ul class="dni" id="dni" role="listbox" aria-label="Dni">
					{#each dniOk.dni as x, i (klucDna(x))}
						<!-- svelte-ignore a11y_click_events_have_key_events (the field listens) -->
						<li role="option" id="d{i}" aria-selected={i === nai} onmousedown={(e) => e.preventDefault()} onclick={() => nastavDen(x)}>
							<i class="farba" style:--lit={FARBY[x.farba] ?? '#FFFFFF'}></i><span>{x.nazov}</span><em>{datum(x.d)}</em>
						</li>
					{:else}
						<li class="nie">{dniOk.mimo ? `${datum(dniOk.mimo)}: program sa pripravuje najviac na rok dopredu a dva mesiace dozadu.` : 'Taký deň nepoznám. Skús dátum, napr. 20. 12.'}</li>
					{/each}
				</ul>
			{/if}
			<span class="help">Dátum, „nedeľa“, „zajtra“ alebo meno sviatku.</span>
		</div>
		{#if typ === 'omsa'}
			<div class="f"><span class="l" id="lp">Piesne</span>
				<div class="seg vyb" role="radiogroup" aria-labelledby="lp" tabindex="-1" onkeydown={(e) => sipky(e, DRUHY.map(([k]) => k), druh, nastavDruh)}>
					{#each DRUHY as [k, t]}<button type="button" role="radio" aria-checked={druh === k} tabindex={druh === k ? 0 : -1} onclick={() => nastavDruh(k)}>{t}</button>{/each}
				</div>
				<span class="help">{druh === 'liturgicke' ? 'Čísla z JKS a piesne označené v spevníku ako liturgické.' : 'Piesne zo spevníka, ktoré sa hodia k časti omše a ku dňu.'}</span>
			</div>
		{:else}
			<div class="f"><span class="l" id="ld">Dĺžka v minútach</span>
				<div class="seg vyb" role="radiogroup" aria-labelledby="ld" tabindex="-1" onkeydown={(e) => sipky(e, DLZKY[typ], dlzka, (n) => (dlzka = n))}>
					{#each DLZKY[typ] as n}<button type="button" role="radio" aria-checked={dlzka === n} tabindex={dlzka === n ? 0 : -1} onclick={() => (dlzka = n)}>{n}</button>{/each}
				</div>
			</div>
			<div class="f"><label for="tema">Téma</label>
				<select id="tema" value={tema} onchange={(e) => { const t = e.currentTarget.value; odznova(() => (tema = t)); }}>
					<option value="">podľa dňa</option>
					{#each Object.entries(TEMY) as [k, t]}<option value={k}>{t[0].toUpperCase() + t.slice(1)}</option>{/each}
				</select>
			</div>
		{/if}
		<div class="f"><label for="meno">Názov</label>
			<input id="meno" bind:value={meno} maxlength="120" autocomplete="off" placeholder={menoDna(typ, den)} />
			<span class="help">Nepovinný, inak sa volá podľa dňa.</span>
		</div>
		<KdeAKto {kde} bez={stary} form="prg-form" />
	</aside>
	<!-- the form that takes the programme off (children) has asked by itself; the one that saves is handled by enhance -->
	<main class="prg-main" onsubmit={(e) => { if (!e.defaultPrevented) odstranuje = true; }}>
		<div class="denh">
			<i class="farba" style:--lit={FARBY[den.farba] ?? '#FFFFFF'} title={den.farba}></i>
			<div>
				<h1 class="page">{den.nazov}</h1>
				<p class="when">{oDni(den)}</p>
				{#if typ === 'omsa' && pr.omsa}<p class="fakty">{[pr.gloria ? 'Glória sa spieva' : 'Bez Glórie', pr.kredo ? 'Krédo sa modlí' : 'bez Kréda', pr.aleluja ? 'Aleluja áno' : 'bez Aleluja'].join(', ')}. {pr.nastroje}</p>{/if}
				<p class="fakty">
					{#each citania as c, i}{#if i}{' · '}{/if}<span class="cit">{c}</span>{/each}
					{#if citania.length && den.evanjelium}<b>{den.evanjelium}</b>{/if}
					<a class="lnk" href={kbs(den.d)} target="_blank" rel="noreferrer">{citania.length ? 'Texty čítaní' : 'Čítania dňa'}</a>
				</p>
			</div>
		</div>
		{#if predvecer}<p class="predvecer">Omša večer už platí na ďalší deň. <button class="btn sm" type="button" onclick={() => nastavDen(predvecer)}>{predvecer.nazov}</button></p>{/if}
		{#if sprava}<p class="sprava" role="status">{sprava}{#if spat}{' '}<button class="btn sm" type="button" onclick={vrat}><Undo width="15" height="15" aria-hidden="true" />Vrátiť moje zmeny</button>{/if}</p>{/if}

		{#if neslavi}
			{@const vigilia = den.id === 'holy_saturday_v'}
			{@const piatok = den.id === 'friday_of_the_passion_of_the_lord'}
			{@const stvrtok = vRoku('holy_thursday_v')}
			{@const nedela = vRoku('easter_sunday')}
			<div class="sheet neslavi">
				<h3 class="sec">{vigilia ? 'Veľkonočná vigília má vlastný poriadok' : `Na ${piatok ? 'Veľký piatok' : 'Bielu sobotu'} sa svätá omša neslávi`}</h3>
				<p>{vigilia ? 'Svetlo, Exultet, sedem čítaní so žalmami a krst. Program pre ňu sa zatiaľ nezostavuje.' : piatok ? 'Popoludní sú obrady umučenia Pána. Majú vlastný poriadok a program pre ne sa zatiaľ nezostavuje.' : 'Omšou je až Veľkonočná vigília po západe slnka.'}</p>
				<p class="go">
					{#if stvrtok}<button class="btn" type="button" onclick={() => nastavDen(stvrtok)}>{stvrtok.nazov}</button>{/if}
					{#if nedela}<button class="btn" type="button" onclick={() => nastavDen(nedela)}>{nedela.nazov}</button>{/if}
				</p>
			</div>
		{:else}
			<ol class="sheet prg" aria-label="Program" bind:this={zoznam}>
				{#each l as x (x.miesto)}
					{@const piesen = x.druh === 'piesen' || x.druh === 'jks' || x.druh === 'prazdne'}
					<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a row the arrows walk) -->
					<li class="rd {x.druh}" class:slaby={!piesen} data-m={x.miesto} tabindex={x.miesto === akt ? 0 : -1} aria-current={x.miesto === akt ? 'true' : undefined}
						onclick={(e) => { if (!(e.target as HTMLElement).closest('.vyberac, button')) { riadok = x.miesto; if (vyber && vyber.miesto !== x.miesto) vyber = null; } }} onkeydown={(e) => klavesRiadka(e, x)}>
						<span class="kde">{x.nazov}</span>
						<div class="co">
							<div class="tit"><b>{x.t}</b>{#if x.a}{' '}<span class="aut">{x.a}</span>{/if}{#if x.naKontrolu}{' '}<span class="mk">na kontrolu</span>{/if}</div>
							{#if x.preco.length}<div class="preco">{x.preco.join(' · ')}</div>{/if}
							{#if x.varovanie}<div class="var">{x.varovanie}</div>{/if}
							{#if x.modlitba}<Modlitba id={x.modlitba} />{/if}
						</div>
						<span class="ton">{#if x.k}<span class="key-i" title={x.pk && x.pk !== x.k ? `zapísaná v ${x.pk}` : 'tónina piesne'}>{x.k}</span>{:else if x.druh === 'piesen'}<span class="aut">bez tóniny</span>{/if}</span>
						<span class="akcie">
							{#if x.mozno}
								<button class="btn sm" type="button" tabindex="-1" onclick={() => ina(x.miesto)}>Iná</button>
								<button class="btn sm" type="button" tabindex="-1" onclick={() => (vyber?.miesto === x.miesto && !vyber.pridat ? (vyber = null) : otvorVyber(x.miesto))}>Vybrať</button>
							{/if}
							<button class="btn sm ik" type="button" tabindex="-1" aria-label="Vynechať {x.nazov}" title="Vynechať" onclick={() => vynechaj(x.miesto)}><Close width="15" height="15" aria-hidden="true" /></button>
						</span>
						{#if vyber?.miesto === x.miesto}
							<div class="vyberac">
								<div class="field"><Search width="17" height="17" aria-hidden="true" />
									<input bind:value={vq} oninput={() => (vi = 0)} onkeydown={klavesVyberu} autocomplete="off" role="combobox" aria-expanded="true" aria-controls="vl" aria-activedescendant="v{vi}"
										placeholder={vyber.co === 'modlitba' ? 'Hľadaj modlitbu' : 'Hľadaj pieseň alebo číslo JKS'} aria-label={vyber.co === 'modlitba' ? 'Hľadať modlitbu' : 'Hľadať pieseň'} />
								</div>
								<!-- svelte-ignore a11y_click_events_have_key_events (the field listens) -->
								<ul id="vl" role="listbox" aria-label={vyber.co === 'modlitba' ? 'Modlitby' : 'Piesne'}>
									{#if vyber.co === 'modlitba'}
										{#each modlitbyOk as [id, m], i (id)}
											<li role="option" id="v{i}" aria-selected={i === vi} onmousedown={(e) => e.preventDefault()} onclick={() => vezmi(i)}><span><b>{m.t}</b><small>{m.text.split('\n')[0]}</small></span></li>
										{:else}<li class="nie">Takú modlitbu tu nemám.</li>{/each}
									{:else}
										{#each piesneOk as { k, preco, zle }, i (k.id)}
											<li role="option" id="v{i}" aria-selected={i === vi} onmousedown={(e) => e.preventDefault()} onclick={() => vezmi(i)}>
												<span><b>{k.t}</b> <span class="aut">{k.a}</span><small class:zle>{preco}</small></span>{#if k.k}<span class="key-i">{k.k}</span>{/if}
											</li>
										{:else}<li class="nie">{vq.trim() ? 'V spevníku ani v JKS nič také nie je.' : vyber.pridat ? 'Napíš názov, interpreta alebo číslo JKS.' : 'Na toto miesto spevník vhodnú pieseň nemá. Napíš názov alebo číslo JKS.'}</li>{/each}
									{/if}
								</ul>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
			<p class="pod">
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'piesen', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať pieseň</button>
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'modlitba', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať modlitbu</button>
				{#each vynechane as m (m.miesto)}<button class="btn sm" type="button" onclick={() => vratMiesto(m.miesto)}><Undo width="15" height="15" aria-hidden="true" />Vrátiť: {m.nazov}</button>{/each}
				{#if zmenene(u)}<button class="btn sm" type="button" onclick={() => { odznova(() => {}, 'Program je znova celý z návrhu.'); naRiadok(); }}>Navrhnúť odznova</button>{/if}
			</p>
			{#if nepotvrdene.length}
				<p class="note">Kam sa hodia, určil počítač a nikto to ešte nepotvrdil: {#each nepotvrdene as x, i (x.miesto)}{i ? ', ' : ''}<a class="lnk" href="/lyrics/song/{x.id}{jeMoja(x.id) ? '/zaradenie' : ''}" target="_blank" onclick={() => (pozri = true)}>{x.t}</a>{/each}.</p>
			{/if}
		{/if}
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<form class="prg-act" id="prg-form" method="POST" {action} bind:this={formular} use:enhance={() => { uklada = true; return async ({ update }) => { await update({ reset: false }); uklada = false; }; }}>
			<input type="hidden" name="program" value={obsah} />
			{#if !neslavi}<button class="btn pri" disabled={uklada}>{uklada ? 'Ukladám…' : 'Uložiť program'}<kbd>Ctrl S</kbd></button>{/if}
			<a class="btn" href={cancel}>Zrušiť</a>
			{#if !neslavi}
				<span class="suhrn">{suhrn(l, typ)}</span>
				<span class="klavesy"><span><kbd>↑</kbd><kbd>↓</kbd> riadok</span><span><kbd>medzera</kbd> iná</span><span><kbd>↵</kbd> vybrať</span><span><kbd>Del</kbd> vynechať</span></span>
			{/if}
		</form>
		{@render children?.()}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
