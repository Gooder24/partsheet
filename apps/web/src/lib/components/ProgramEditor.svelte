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
	import { bez, citajCas, denTyzdna, datum, FARBY, kbs, kedyJe, klucDna, menoDna, najdiDen, oDni, plusDni, pravidla, textyNa } from '#lib/program/den.ts';
	import { autoriOrd, miesta, zakaz, type Kniha } from '#lib/program/navrh.ts';
	import { MODLITBY } from '#lib/program/modlitby.ts';
	import { celyRuzenec, DESIATKY, ruzenecDna, RUZENCE, VSETKY_MODLITBY, type Ruzenec } from '#lib/program/ruzenec.ts';
	import { PROSBY, ZAMYSLENIA } from '#lib/program/prosby.ts';
	import { MINUTY, naMiesta, odkazCitania, odSady, popisCitania, sady, zOdkazu, type VyberCitania } from '#lib/biblia/citania.ts';
	import { citajOdkaz, odkazBiblie, zBiblie } from '#lib/biblia/odkaz.ts';
	import type { NajdenyText } from '#lib/server/biblia.ts';
	import { BEZ_ZMENY, bezCitani, bezRiadka, bezVybranych, daj, dajObsah, dalsia, kdeJe, moznosti, najdiPiesen, nanovo, obsah as obsahRiadka, otvor, podrz, presun, pridaj, riadky, temyCitani, zmenene, type Obsah, type Uprava } from '#lib/program/uprava.ts';
	import { DLZKY, jeKluc, NALADY, ORD, PODLA, suhrn, TEMY, TYPY, type Den, type Druh, type Jks, type Minuly, type Nalada, type Piesen, type Podla, type Polozka, type Typ, type Zadanie } from '#lib/program/typy.ts';
	import Slova from './Slova.svelte';
	import KdeAKto from './KdeAKto.svelte';
	import PoleDna from './PoleDna.svelte';
	import type { Vyber } from '#lib/spolocenstva.ts';

	// program: the saved one being changed, nothing for a new one. action: the form action that saves it.
	// kde: whose it is and where it is sung; stary: an old one that may stay without a community
	// children: what stands under the save bar (taking the programme off)
	// moje: in how many of this person's songbooks and programmes a song is; preklady: the translations of the Bible that
	// are here; citania: the readings of the days that are here already
	type Ulozeny = { typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string; texty?: boolean; cas?: string; predvecer?: boolean; citaniaZ?: string; podla?: Podla; nalada?: Nalada; ordinar?: string; meno: string; polozky: Polozka[] };
	let { dnes, dni, minule, piesne, moje, preklady, citania: znameCitania, program = null, error = null, cancel, action, kde, stary = false, children }: {
		dnes: string; dni: Den[]; minule: Minuly[]; piesne: Piesen[]; moje: Record<number, number>; preklady: { k: string; meno: string }[]; citania: Record<string, VyberCitania[]>; program?: Ulozeny | null; error?: string | null; cancel: string; action?: string; kde: Vyber; stary?: boolean; children?: Snippet } = $props();

	const kniha = $derived<Kniha>({ piesne, jks: jks as Jks[], minule, moje });
	const biblia = $derived(preklady.length > 0);
	const start = untrack(() => program);
	const vPoli = (x: Den) => (x.vecer ? x.nazov : datum(x.d));
	let typ = $state<Typ>(start?.typ ?? 'omsa');
	let den = $state.raw<Den>(start?.den ?? untrack(() => najdiDen('nedeľa', dni, dnes).dni[0]));
	let druh = $state<Druh>(start?.druh ?? 'mladeznicke');
	let dlzka = $state(start?.dlzka ?? 60);
	let tema = $state(start?.tema ?? '');
	let meno = $state(start?.meno ?? '');
	let texty = $state(untrack(() => (start ? !!start.texty : true)));
	let citaniaDni = $state.raw<Record<string, VyberCitania[] | null>>(untrack(() => znameCitania));
	let cas = $state(start?.cas ?? '');
	let predvecer = $state(!!start?.predvecer);
	// the readings of another Mass than the one of the day: its day and its first reading
	let sada = $state.raw<{ den: Den; i: number } | null>(untrack(() => { const [k, i] = start?.citaniaZ?.split(':') ?? [], d = dni.find((x) => klucDna(x) === k); return d ? { den: d, i: Number(i) } : null; }));
	let podla = $state<Podla>(start?.podla ?? '');
	let nalada = $state<Nalada>(start?.nalada ?? 'radostna');
	let ordinar = $state(start?.ordinar ?? '');
	let zamiesaj = $state(0);
	const denCitani = $derived(typ === 'omsa' && sada && klucDna(sada.den) !== klucDna(den) ? sada.den : den);
	const citaniaDna = $derived(citaniaDni[klucDna(denCitani)]);
	const vybrane = $derived(citaniaDna && typ === 'omsa' && sada ? odSady(citaniaDna, sada.i) : (citaniaDna ?? undefined));
	const zadanie = $derived<Zadanie>({ typ, den, druh, dlzka, tema, texty: typ === 'omsa' && texty, citania: vybrane, ...(denCitani === den ? {} : { citaniaZ: denCitani }), biblia, zamiesaj,
		...(typ === 'omsa' ? { podla, ordinar, ...(podla === 'nalada' ? { nalada } : {}) } : {}) });
	let u = $state.raw<Uprava>(start ? untrack(() => otvor(kniha, zadanie, start.polozky)) : BEZ_ZMENY);
	const z = $derived<Zadanie>({ ...zadanie, temyCitani: temyCitani(zadanie, u) });
	const pr = $derived(pravidla(den));
	const neslavi = $derived(typ === 'omsa' && !pr.omsa);
	const l = $derived(neslavi ? [] : riadky(kniha, z, u, start?.polozky));
	const naMieste = $derived(new Map((neslavi ? [] : miesta(z)).map((m) => [m.miesto, m])));
	const vynechane = $derived([...naMieste.values()].filter((m) => u.vynechane.has(m.miesto)));
	const nepotvrdene = $derived(l.filter((x) => x.pocitac));
	// back from the tab where someone said where a song fits: the proposal takes it in
	let pozri = false;
	const jeMoja = (id?: number) => piesne.some((p) => p.id === id && p.moja);

	// ---- what changes the whole proposal can be taken back ----
	type Stav = { typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string; texty: boolean; cas: string; predvecer: boolean; sada: typeof sada; podla: Podla; nalada: Nalada; ordinar: string; zamiesaj: number; u: Uprava };
	let spat = $state.raw<Stav | null>(null);
	let sprava = $state('');
	const teraz = (): Stav => ({ typ, den, druh, dlzka, tema, texty, cas, predvecer, sada, podla, nalada, ordinar, zamiesaj, u });
	function odznova(zmena: () => void, veta = 'Program je navrhnutý odznova.') {
		spat = zmenene(u) ? teraz() : null;
		sprava = spat ? veta : '';
		vyber = null;
		u = BEZ_ZMENY;
		zmena();
	}
	function vrat() {
		if (!spat) return;
		({ typ, den, druh, dlzka, tema, texty, cas, predvecer, sada, podla, nalada, ordinar, zamiesaj, u } = spat);
		spat = null;
		sprava = '';
	}
	const jePiesen = (m: string) => { const x = naMieste.get(m); return !!(x?.cast ?? x?.rola); };
	const jeOrd = (m: string) => !!naMieste.get(m)?.ord;
	/** Another way to pick the songs: the ones a person chose themselves stay, the rest is proposed again. */
	function inak(zmena: () => void, kde: (m: string) => boolean) {
		const nove = nanovo(podrz(u, l), kde);
		spat = nove.rucne.size === u.rucne.size ? null : teraz();
		sprava = spat ? 'Uložené piesne nahradil nový návrh.' : '';
		vyber = null;
		u = nove;
		zmena();
	}
	const zamiesajPiesne = () => inak(() => (zamiesaj = 1 + Math.floor(Math.random() * 1e6)), jePiesen);
	const autori = $derived(autoriOrd(piesne));

	// ---- the day and the hour ----
	let poleDna = $state<HTMLInputElement>();
	/** The date it is on: on an eve the texts are already of the next day. */
	const datumSlavenia = $derived(predvecer ? plusDni(den.d, -1) : den.d);
	function pouzi(t: { den: Den; predvecer: boolean }) {
		const x = t.den;
		if (klucDna(x) === klucDna(den)) { predvecer = t.predvecer; return; }
		// what the person picked stays, except what that day forbids
		const von = [...u.rucne].flatMap(([m, v]) => { const p = piesne.find((y) => y.id === v.id), preco = p ? zakaz(p, x) : ''; return preco ? [{ m, veta: `${p!.title} (${preco})` }] : []; });
		const vety = [...von.map((y) => y.veta), ...l.flatMap((y) => { const c = y.rucne && zOdkazu(y.odkaz ?? ''); return c && c.d !== x.d ? [`${y.t} (čítanie iného dňa)`] : []; }), ...(sada ? ['čítania z inej omše'] : [])];
		spat = vety.length ? teraz() : null;
		sprava = vety.length ? `Z programu vypadlo: ${vety.join(', ')}.` : '';
		u = bezCitani({ ...u, rucne: new Map([...u.rucne].filter(([m]) => !von.some((y) => y.m === m))), navrhnute: new Map() }, x.d);
		vyber = null;
		sada = null;
		inyDen = false;
		({ den, predvecer } = t);
	}
	const nastavDen = (x: Den) => pouzi((typ === 'omsa' && !x.vecer && textyNa(dni, x.d, cas)) || { den: x, predvecer: false });
	// the hour is typed digit by digit: the day waits for the whole of it
	let pisanyCas = $state<string | null>(null);
	let cakaCas: ReturnType<typeof setTimeout> | undefined;
	function podlaCasu() {
		clearTimeout(cakaCas);
		if (cakaCas === undefined) return;
		cakaCas = undefined;
		// a Mass at midnight belongs to the evening before it
		const t = typ !== 'omsa' || !cas || (den.vecer && cas < '04:00') ? null : textyNa(dni, datumSlavenia, cas);
		if (t) pouzi(t);
	}
	const nastavCas = (c: string) => { cas = c; clearTimeout(cakaCas); cakaCas = setTimeout(podlaCasu, 600); };
	/** The next day when its texts are already read on this evening. */
	const dalsiDen = $derived.by(() => {
		if (typ !== 'omsa' || neslavi || den.vecer || predvecer) return null;
		const t = textyNa(dni, den.d, '23:59');
		return t?.predvecer ? t.den : null;
	});
	const tentoDen = $derived(predvecer ? dni.find((x) => x.d === datumSlavenia && !x.vecer) : undefined);

	// ---- its readings ----
	// the readings of the day come once it is chosen; till then, and when they cannot come, the same places from the Bible stand in
	$effect(() => {
		const kluc = klucDna(denCitani);
		if (kluc in citaniaDni || neslavi) return;
		let plati = true;
		void fetch(`/citania.json?den=${kluc}`).then((r) => (r.ok ? r.json() : null), () => null).then((s: { citania: VyberCitania[] | null } | null) => {
			if (!plati) return;
			// words that only came are not a change someone made
			const ciste = obsah === naZaciatku;
			citaniaDni = { ...citaniaDni, [kluc]: s?.citania ?? null };
			if (ciste) naZaciatku = obsah;
		});
		return () => { plati = false; };
	});
	let inyDen = $state(false);
	let poleCitani = $state<HTMLInputElement>();
	/** The Masses to take the readings from: those of this day, and of another one a person asked for. */
	const omse = $derived([den, ...(denCitani === den ? [] : [denCitani])].map((d) => {
		const l = sady(citaniaDni[klucDna(d)] ?? []);
		return { d, l: l.length ? l : [{ i: -1, meno: d.nazov }] };
	}));
	const tato = $derived(`${klucDna(denCitani)}|${vybrane?.[0]?.i ?? -1}`);
	function nastavSadu(d: Den, i: number) {
		const bez = bezVybranych(u), po = u.rucne.size !== bez.rucne.size;
		spat = po ? teraz() : null;
		sprava = po ? 'Čítania vybraté po jednom nahradili čítania tejto omše.' : '';
		vyber = null;
		inyDen = false;
		// with songs picked by the readings other readings mean other songs, else these stay
		u = podla === 'citania' ? nanovo(podrz(bez, l), jePiesen) : podrz(bez, l);
		const prva = citaniaDni[klucDna(den)]?.[0]?.i ?? -1;
		sada = klucDna(d) === klucDna(den) && (i < 0 || i === prva) ? null : { den: d, i };
	}
	async function vyberSadu(e: Event & { currentTarget: HTMLSelectElement }) {
		const v = e.currentTarget.value;
		if (v !== 'iny') { const [k, i] = v.split('|'); nastavSadu(omse.find((o) => klucDna(o.d) === k)!.d, Number(i)); return; }
		e.currentTarget.value = tato;
		inyDen = true;
		await tick();
		poleCitani?.focus();
	}
	/** The readings as they stand now, to see at once whether they are the right ones. */
	const citania = $derived.by(() => {
		const c = vybrane?.length ? naMiesta(vybrane) : {}, r = denCitani.citania;
		const v: [string, string, string | undefined][] = [['citanie1', '1. čítanie', c.citanie1?.odkaz ?? r?.c[0]], ['zalm', 'Žalm', c.zalm?.odkaz ?? r?.z], ['citanie2', '2. čítanie', c.citanie2?.odkaz ?? (c.citanie1 ? undefined : r?.c[1])], ['evanjelium', 'Evanjelium', c.evanjelium?.odkaz ?? r?.e]];
		return v.flatMap(([m, meno, t]) => { const x = l.find((y) => y.miesto === m && y.druh === 'slovo'); return x || t ? [{ m, meno, t: x?.t ?? t!, a: x?.a ?? '', riadok: !!x }] : []; });
	});
	const vRoku = (id: string) => dni.find((x) => x.id === id && x.d.slice(0, 4) === den.d.slice(0, 4));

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
	function posun(m: string, o: 1 | -1) {
		spat = null;
		sprava = '';
		vyber = null;
		u = podrz(presun(u, l, m, l.findIndex((x) => x.miesto === m) + o), l);
		naRiadok(m);
	}
	const vratMiesto = (m: string) => { spat = null; sprava = ''; u = podrz({ ...u, vynechane: new Set([...u.vynechane].filter((x) => x !== m)) }, l); naRiadok(m); };

	// ---- the picker: another song for a row, or a line to add under it ----
	type Co = 'piesen' | 'modlitba' | 'desiatok' | 'biblia' | 'vlastny';
	const HLADA: Record<Exclude<Co, 'vlastny'>, [string, string, string]> = {
		piesen: ['Hľadaj pieseň alebo číslo JKS', 'Hľadať pieseň', 'Piesne'], modlitba: ['Hľadaj modlitbu', 'Hľadať modlitbu', 'Modlitby'],
		desiatok: ['Hľadaj tajomstvo', 'Hľadať tajomstvo', 'Desiatky ruženca'], biblia: ['Jn 3, 16 alebo slová z Biblie', 'Hľadať v Biblii', 'Čítania a Biblia']
	};
	let vyber = $state<{ miesto: string; co: Co; pridat: boolean } | null>(null);
	/** What the button Vybrať opens on a row, null where there is nothing to choose. */
	const coRiadka = (x: Polozka): Co | null => (naMieste.get(x.miesto)?.pevne && jeOrd(x.miesto) ? 'modlitba' : x.mozno ? 'piesen' : x.druh === 'slovo' ? 'biblia' : x.druh === 'vlastny' ? 'vlastny' : x.modlitba ? (DESIATKY[x.modlitba] ? 'desiatok' : 'modlitba') : null);
	let vq = $state('');
	let vi = $state(0);
	const kamPiesen = $derived(vyber?.co === 'piesen' && !vyber.pridat ? vyber.miesto : null);
	// the best ones for the place do not change with what is typed
	const vhodne = $derived(kamPiesen ? moznosti(kniha, z, l, kamPiesen) : []);
	const piesneOk = $derived(vyber?.co === 'piesen' ? najdiPiesen(kniha, z, l, kamPiesen, vq, vhodne) : []);
	/** One thing to choose that is not a song: `obsah` goes to the row, `rada` are more rows at once, `hladaj` goes on searching,
	 *  `piesen` is a song for a part of the Mass that is prayed or sung. */
	type Slovna = { kluc: string; t: string; a?: string; popis: string; obsah?: Obsah; piesen?: number; co?: VyberCitania['co']; rada?: string[]; hladaj?: string };
	const sedi = (...s: string[]) => bez(s.join(' ')).includes(bez(vq));
	const modlitby = $derived.by((): Slovna[] => {
		if (vyber?.co !== 'modlitba') return [];
		// a prayer of the Mass is swapped for another of the Mass, the others come under it
		const omsove = !vyber.pridat && !!VSETKY_MODLITBY[l.find((x) => x.miesto === vyber!.miesto)?.modlitba ?? '']?.omsa;
		const spievane = !vyber.pridat && jeOrd(vyber.miesto) ? moznosti(kniha, z, l, vyber.miesto).filter((k) => sedi(k.t, k.a)).map((k): Slovna => ({ kluc: `p${k.id}`, t: k.t, a: k.a, popis: ['spievané', ...k.preco].join(' · '), piesen: k.id })) : [];
		return [...spievane, ...Object.entries(MODLITBY).filter(([, m]) => sedi(m.t, m.text)).sort(([, a], [, b]) => Number(!!b.omsa === omsove) - Number(!!a.omsa === omsove))
			.map(([id, m]) => ({ kluc: id, t: m.t, a: m.omsa ? 'omša' : '', popis: m.text.split('\n')[0].replace(/^[KR]\.: /, ''), obsah: { modlitba: id } }))];
	});
	const desiatky = $derived.by((): Slovna[] => {
		if (vyber?.co !== 'desiatok') return [];
		const dnesny = ruzenecDna(den.d), rady = [dnesny, ...(Object.keys(RUZENCE) as Ruzenec[]).filter((r) => r !== dnesny)];
		return rady.flatMap((r): Slovna[] => {
			const kedy = r === dnesny ? `modlí sa v tento deň (${denTyzdna(den.d)})` : '';
			return [...(vyber!.pridat && sedi('cely ruzenec', RUZENCE[r].t) ? [{ kluc: r, t: `Celý ${RUZENCE[r].t[0].toLowerCase()}${RUZENCE[r].t.slice(1)}`, popis: ['päť desiatkov', kedy].filter(Boolean).join(', '), rada: celyRuzenec(r) }] : []),
				...celyRuzenec(r).filter((id) => sedi(RUZENCE[r].t, DESIATKY[id].t)).map((id) => ({ kluc: id, t: DESIATKY[id].t, popis: `${RUZENCE[r].t}, ${DESIATKY[id].n}. desiatok`, obsah: { modlitba: id } }))];
		});
	});
	let preklad = $state('');
	let najdene = $state.raw<{ q: string; l: NajdenyText[] }>({ q: '', l: [] });
	$effect(() => {
		const q = vyber?.co === 'biblia' && biblia ? vq.trim() : '', p = preklad;
		if (q.length < 2) { najdene = { q: '', l: [] }; return; }
		let plati = true;
		const cas = setTimeout(() => void fetch(`/biblia.json?q=${encodeURIComponent(q)}${p ? `&preklad=${p}` : ''}`).then((r) => (r.ok ? r.json() : null), () => null).then((s: { najdene: NajdenyText[] } | null) => { if (plati) najdene = { q, l: s?.najdene ?? [] }; }), 120);
		return () => { plati = false; clearTimeout(cas); };
	});
	const DRUH_CITANIA: Record<VyberCitania['co'], string> = { citanie: 'Čítanie', zalm: 'Žalm', sekvencia: 'Sekvencia', evanjelium: 'Evanjelium' };
	const slovoBozie = $derived.by((): Slovna[] => {
		if (vyber?.co !== 'biblia') return [];
		const dna: [Den, VyberCitania[]][] = [[denCitani, vybrane ?? []], ...(denCitani === den ? [] : [[den, citaniaDni[klucDna(den)] ?? []] as [Den, VyberCitania[]]])];
		const zDna = dna.flatMap(([d, l]) => { const mena = new Map(sady(l).map((s) => [l.find((c) => c.i === s.i)!.sekcia, s.meno])); return l.filter((c) => sedi(DRUH_CITANIA[c.co], c.odkaz, c.veta, c.zaciatok)).map((c): Slovna => {
			const p = popisCitania(c);
			return { co: c.co, kluc: `c${d.d}${c.i}`, t: c.odkaz, a: [DRUH_CITANIA[c.co], c.alebo && 'iná možnosť', c.sekcia !== vybrane?.[0]?.sekcia && mena.get(c.sekcia)].filter(Boolean).join(', '), popis: p.a, obsah: { odkaz: odkazCitania(d.d, c.i, typ === 'omsa'), ...p, min: MINUTY[c.co] } };
		}); });
		// in the place of a reading of the Mass the Bible is read as one, with what the people answer
		const druhMiesta = { citanie1: 'citanie', citanie2: 'citanie', zalm: 'zalm', evanjelium: 'evanjelium' }[vyber.miesto];
		if (!vyber.pridat && druhMiesta) zDna.sort((a, b) => Number(b.co === druhMiesta) - Number(a.co === druhMiesta));
		const citanie = typ === 'omsa' && !vyber.pridat && citania.some((c) => c.m === vyber!.miesto);
		// a verse found by its words is where one looks further: what is around it, its whole chapter
		const miesto = !!citajOdkaz(najdene.q);
		return [...zDna, ...najdene.l.map((n): Slovna => ({ kluc: `b${n.odkaz || n.t}`, t: n.t, a: n.kniha, popis: n.ukazka, ...(miesto && n.odkaz ? { obsah: { odkaz: odkazBiblie(n.odkaz, citanie, preklad), t: n.t, a: n.kniha, min: 3 } } : { hladaj: n.odkaz || `${n.t} ` }) }))];
	});
	const slovne = $derived(vyber?.co === 'modlitba' ? modlitby : vyber?.co === 'desiatok' ? desiatky : slovoBozie);
	const naVyber = $derived(vyber?.co === 'piesen' ? piesneOk.length : slovne.length);
	async function otvorVyber(miesto: string, co: Co = 'piesen', pridat = false) {
		uloz();
		if (co === 'vlastny') {
			if (pridat) { const kam = dalsiPridany(u); u = podrz(pridaj(kniha, u, { miesto: kam, po: miesto, text: '', t: '' }), l); miesto = kam; await tick(); }
			const x = l.find((y) => y.miesto === miesto);
			koncept = { miesto, t: x?.t ?? '', text: x?.text ?? '', min: x?.min ?? 2, zdroj: x?.zdroj ?? '' };
		}
		vyber = { miesto, co, pridat: pridat && co !== 'vlastny' };
		riadok = miesto;
		vq = '';
		vi = 0;
		await tick();
		const pole = zoznam?.querySelector<HTMLInputElement>('.vyberac :is(input, textarea)');
		pole?.focus({ preventScroll: true });
		pole?.closest('.vyberac')?.scrollIntoView({ block: 'nearest' });
	}
	function vezmi(i: number) {
		if (!vyber) return;
		const { miesto, co, pridat } = vyber;
		if (co !== 'piesen') return vezmiSlovo(slovne[i], miesto, pridat);
		const id = piesneOk[i]?.k.id;
		if (!id) return;
		const kam = pridat ? dalsiPridany(u) : miesto;
		// a song that stood elsewhere moves here, and that can be taken back
		const bola = kdeJe(kniha, l, id, kam);
		spat = bola ? teraz() : null;
		sprava = !bola ? '' : bola.miesto.startsWith('pridane') ? 'Pieseň sa presunula z pridaného riadka, ten je preč.' : `Pieseň sa presunula z miesta ${bola.nazov}, to dostalo nový návrh.`;
		vyber = null;
		u = podrz(pridat ? pridaj(kniha, u, { miesto: kam, po: miesto, id }) : daj(kniha, u, kam, id), l);
		naRiadok(kam);
	}
	const dalsiPridany = (v: Uprava) => `pridane${Math.max(0, ...v.pridane.map((p) => Number(p.miesto.slice(7)) || 0)) + 1}`;
	function vezmiSlovo(s: Slovna | undefined, miesto: string, pridat: boolean) {
		if (!s) return;
		if (s.hladaj !== undefined) { vq = s.hladaj; vi = 0; zoznam?.querySelector<HTMLInputElement>('.vyberac input')?.focus(); return; }
		let v = u, kam = miesto;
		// the last one first: each goes right under the row, above those added before it
		if (pridat) for (const o of (s.rada?.map((modlitba): Obsah => ({ modlitba })) ?? [s.obsah!]).reverse()) v = pridaj(kniha, v, { miesto: (kam = dalsiPridany(v)), po: miesto, ...o });
		else v = s.piesen ? daj(kniha, v, miesto, s.piesen) : dajObsah(v, miesto, s.obsah!);
		spat = null;
		sprava = '';
		vyber = null;
		u = podrz(v, l);
		naRiadok(kam);
	}

	// ---- a text of one's own: written into the programme a moment after the last key ----
	let koncept = $state<{ miesto: string; t: string; text: string; min: number; zdroj: string } | null>(null);
	let cakaText: ReturnType<typeof setTimeout> | undefined;
	function uloz() {
		clearTimeout(cakaText);
		cakaText = undefined;
		const x = koncept && l.find((y) => y.miesto === koncept!.miesto);
		if (koncept && x && (x.t !== koncept.t || x.text !== koncept.text || (x.zdroj ?? '') !== koncept.zdroj)) u = podrz(dajObsah(u, koncept.miesto, { t: koncept.t, text: koncept.text, min: koncept.min, ...(koncept.zdroj ? { zdroj: koncept.zdroj } : {}) }), l);
	}
	const zdrojRiadka = (x: Polozka) => { const p = zBiblie(x.odkaz ?? '')?.preklad; return x.zdroj ?? [x.t, p && preklady.find((y) => y.k === p)?.meno].filter(Boolean).join(', '); };
	/** Where a reading is from, as the screen says it; its place in the Bible until someone writes something else. */
	function nastavZdroj(x: Polozka, v: string) {
		const { zdroj: _, ...o } = obsahRiadka(x);
		u = podrz(dajObsah(u, x.miesto, v === zdrojRiadka({ ...x, zdroj: undefined }) ? o : { ...o, zdroj: v }), l);
	}
	const PREDLOHY = [...PROSBY, ...ZAMYSLENIA];
	function vlozPredlohu(p: (typeof PREDLOHY)[number]) {
		if (!koncept) return;
		const svoj = koncept.text.trim() && !PREDLOHY.some((y) => y.text === koncept!.text);
		if (svoj && !confirm('Predloha nahradí, čo je napísané. Pokračovať?')) return;
		koncept.text = p.text;
		if (!koncept.t) koncept.t = PROSBY.includes(p) ? 'Prosby' : 'Zamyslenie';
		uloz();
	}
	$effect(() => { if (vyber?.co !== 'vlastny') { clearTimeout(cakaText); koncept = null; } });
	const pise = () => { clearTimeout(cakaText); cakaText = setTimeout(uloz, 400); };
	const hotovyText = () => { uloz(); const m = vyber?.miesto; vyber = null; koncept = null; naRiadok(m); };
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
		if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey) return;
		const i = l.findIndex((y) => y.miesto === x.miesto);
		if (e.altKey) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); posun(x.miesto, e.key === 'ArrowDown' ? 1 : -1); } return; }
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); vyber = null; const k = l[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (k) naRiadok(k.miesto); }
		else if (e.key === ' ') { e.preventDefault(); if (x.mozno) ina(x.miesto); }
		else if (e.key === 'Enter') { e.preventDefault(); const co = coRiadka(x); if (co) otvorVyber(x.miesto, co); }
		else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); vynechaj(x.miesto); }
		else if (e.key === 'Escape') vyber = null;
	}

	// ---- saving ----
	let formular: HTMLFormElement;
	let uklada = $state(false);
	let odstranuje = $state(false);
	// a new programme is worth a question once a person touched it, a saved one as soon as it is not what was saved
	const zmeneny = $derived(!!program || zmenene(u) || !!meno);
	const obsah = $derived(JSON.stringify({ typ, den: klucDna(den), druh, dlzka, tema, texty: z.texty, cas, predvecer, citaniaZ: denCitani === den && !sada ? undefined : `${klucDna(denCitani)}:${vybrane?.[0]?.i ?? 0}`, podla: z.podla, nalada: z.nalada, ordinar: z.ordinar, meno, polozky: l.map(({ miesto, nazov, druh, id, modlitba, odkaz, text, zdroj, t, a, k, pk, min }) => ({ miesto, nazov, druh, id, modlitba, odkaz, text, zdroj, t, a, k, pk, min })) }));
	let naZaciatku = $state.raw(untrack(() => obsah));
	const neulozene = $derived(zmeneny && obsah !== naZaciatku && !uklada && !odstranuje);
	// a link in the app or Back asks here, closing the tab asks by itself (beforeunload below)
	beforeNavigate((kam) => { if (neulozene && kam.type !== 'leave' && !confirm('Program nie je uložený. Odísť a zahodiť ho?')) kam.cancel(); });
	function klaves(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) { e.preventDefault(); uloz(); podlaCasu(); void tick().then(() => { if (!neslavi && !uklada) formular.requestSubmit(); }); }
	}
	// arrows walk a group of choices, as in any other one
	function sipky<T>(e: KeyboardEvent, hodnoty: readonly T[], teraz: T, daj: (x: T) => void) {
		const o = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0, skupina = e.currentTarget as HTMLElement;
		if (!o) return;
		e.preventDefault();
		daj(hodnoty[(hodnoty.indexOf(teraz) + o + hodnoty.length) % hodnoty.length]);
		tick().then(() => skupina.querySelector<HTMLElement>('[aria-checked=true]')?.focus());
	}
	const TYPY_L = Object.keys(TYPY) as Typ[], DRUHY: [Druh, string][] = [['mladeznicke', 'Mládežnícke'], ['jks', 'Z JKS']];
	const nastavTyp = (t: Typ) => { if (t !== typ) odznova(() => { typ = t; if (DLZKY[t].length && !DLZKY[t].includes(dlzka)) dlzka = 60; const d = den.vecer ? null : textyNa(dni, datumSlavenia, t === 'omsa' ? cas : ''); if (d) pouzi(d); }); };
	const PLATNO: [boolean, string][] = [[true, 'Všetko'], [false, 'Len piesne']];
	const nastavTexty = (t: boolean) => { vyber = null; texty = t; };
	const nastavDruh = (d: Druh) => { if (d !== druh) odznova(() => (druh = d)); };
	// a phone would open its keyboard over the programme
	onMount(() => { if (!program && matchMedia('(hover: hover)').matches) poleDna?.focus(); });
</script>

<svelte:window onkeydown={klaves} onbeforeunload={(e) => { if (neulozene) e.preventDefault(); }} />
<svelte:document onvisibilitychange={() => { if (pozri && document.visibilityState === 'visible') { pozri = false; void invalidateAll(); } }} />

<div class="shell">
	<aside class="zadanie">
		<h2>{program ? 'Upraviť program' : 'Nová omša alebo chvály'}</h2>
		<p class="when">Povedz čo, kde a kedy, zvyšok sa navrhne sám.</p>
		<ul class="list flat typy" role="radiogroup" aria-label="Druh programu" onkeydown={(e) => sipky(e, TYPY_L, typ, nastavTyp)}>
			{#each TYPY_L as t}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_to_interactive_role (the group listens) -->
				<li role="radio" tabindex={t === typ ? 0 : -1} aria-checked={t === typ} aria-current={t === typ ? 'true' : undefined} onclick={() => nastavTyp(t)}><span class="t">{TYPY[t]}</span><span class="c"></span></li>
			{/each}
		</ul>
		<KdeAKto {kde} bez={stary} form="prg-form" miestoPrve />
		<PoleDna id="den" zoznam="dni" label="Deň alebo sviatok" text={predvecer ? datum(datumSlavenia) : vPoli(den)} {dni} {dnes} placeholder="20. 12. alebo Turíce" help="Dátum, „nedeľa“, „zajtra“ alebo meno sviatku."
			vybral={nastavDen} dalej={() => { if (!neslavi) naRiadok(); }} bind:vstup={poleDna} />
		<div class="f"><label for="cas">Začiatok</label>
			<input id="cas" value={pisanyCas ?? cas} inputmode="numeric" maxlength="7" autocomplete="off" placeholder="18:00" oninput={(e) => { pisanyCas = e.currentTarget.value; const c = citajCas(pisanyCas); if (c !== null) nastavCas(c); }} onblur={() => { pisanyCas = null; podlaCasu(); }} />
			{#if typ === 'omsa'}<span class="help">V sobotu a pred sviatkom majú omše od 16:00 texty ďalšieho dňa.</span>{/if}
		</div>
		{#if typ === 'omsa'}
			<div class="f"><span class="l" id="lp">Piesne</span>
				<div class="seg vyb" role="radiogroup" aria-labelledby="lp" tabindex="-1" onkeydown={(e) => sipky(e, DRUHY.map(([k]) => k), druh, nastavDruh)}>
					{#each DRUHY as [k, t]}<button type="button" role="radio" aria-checked={druh === k} tabindex={druh === k ? 0 : -1} onclick={() => nastavDruh(k)}>{t}</button>{/each}
				</div>
				<span class="help">{druh === 'jks' ? 'Čísla z JKS, liturgické časti omše sú zo spevníka.' : 'Piesne zo spevníka, ktoré sa hodia k časti omše a ku dňu.'}</span>
			</div>
			{#if druh === 'mladeznicke'}
				<div class="f"><label for="podla">Vybrať piesne</label>
					<select id="podla" value={podla} onchange={(e) => { const v = e.currentTarget.value; if (jeKluc(PODLA, v)) inak(() => (podla = v), jePiesen); }}>
						{#each Object.entries(PODLA) as [k, t]}<option value={k}>{t}</option>{/each}
					</select>
					{#if podla === 'nalada'}
						<select aria-label="Nálada" value={nalada} onchange={(e) => { const v = e.currentTarget.value; if (jeKluc(NALADY, v)) inak(() => (nalada = v), jePiesen); }}>
							{#each Object.entries(NALADY) as [k, n]}<option value={k}>{n.t}</option>{/each}
						</select>
					{/if}
					<span class="help">{podla === 'citania' ? 'O čom sú čítania tejto omše, o tom sú aj piesne.' : podla === 'nalada' ? 'Obdobie a časť omše platia ďalej.' : podla === 'hudobnik' ? (Object.keys(moje).length ? 'Prednosť majú piesne z tvojich spevníkov a programov.' : 'Zatiaľ nemáš vlastný spevník ani program, vyberá sa podľa dňa.') : 'Obdobie, sviatok a téma dňa.'}</span>
				</div>
			{/if}
			<button class="btn sm miesat" type="button" onclick={zamiesajPiesne}>Iný návrh piesní</button>
			<div class="f"><label for="ordinar">Liturgické piesne</label>
				<select id="ordinar" value={ordinar} onchange={(e) => { const v = e.currentTarget.value; inak(() => (ordinar = v), jeOrd); }}>
					<option value="">rovnaké celý mesiac</option><option value="zive">živšie</option><option value="pokojne">pokojnejšie</option>
					{#if autori.length}<optgroup label="Od autora">{#each autori as a (a.k)}<option value="a:{a.k}">{a.meno} ({a.casti.map((c) => ORD[c]).join(', ')})</option>{/each}</optgroup>{/if}
				</select>
				<span class="help">Pane, zmiluj sa, Glória, Aleluja, Svätý, Baránok; čo sa dnes nespieva, v programe nie je.</span>
			</div>
			<div class="f"><span class="l" id="lt">Na plátne</span>
				<div class="seg vyb" role="radiogroup" aria-labelledby="lt" tabindex="-1" onkeydown={(e) => sipky(e, PLATNO.map(([k]) => k), texty, nastavTexty)}>
					{#each PLATNO as [k, t]}<button type="button" role="radio" aria-checked={texty === k} tabindex={texty === k ? 0 : -1} onclick={() => nastavTexty(k)}>{t}</button>{/each}
				</div>
				<span class="help">{texty ? 'Aj čítania, žalm, evanjelium, prosby, modlitby a čo odpovedá ľud.' : 'Bez čítaní, prosieb a odpovedí ľudu.'}</span>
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
			<button class="btn sm miesat" type="button" onclick={zamiesajPiesne}>Iný návrh piesní</button>
		{/if}
		<div class="f"><label for="meno">Názov</label>
			<input id="meno" bind:value={meno} maxlength="120" autocomplete="off" placeholder={menoDna(typ, den)} />
			<span class="help">Nepovinný, inak sa volá podľa dňa.</span>
		</div>
	</aside>
	<!-- the form that takes the programme off (children) has asked by itself; the one that saves is handled by enhance -->
	<main class="prg-main" onsubmit={(e) => { if (!e.defaultPrevented) odstranuje = true; }}>
		<div class="denh">
			<i class="farba" style:--lit={FARBY[den.farba] ?? '#FFFFFF'} title={den.farba}></i>
			<div>
				<h1 class="page">{den.nazov}</h1>
				<p class="when">{oDni(den, predvecer ? '' : cas)}</p>
				{#if typ === 'omsa' && pr.omsa}<p class="fakty">{[pr.gloria ? 'Glória sa spieva' : 'Bez Glórie', pr.kredo ? 'Krédo sa modlí' : 'bez Kréda', pr.aleluja ? 'Aleluja áno' : 'bez Aleluja'].join(', ')}. {pr.nastroje}</p>{/if}
			</div>
		</div>
		{#if predvecer}<p class="predvecer">Omša je {kedyJe(datumSlavenia, cas)}, texty má už z ďalšieho dňa.{#if tentoDen}{' '}<button class="btn sm" type="button" onclick={() => pouzi({ den: tentoDen, predvecer: false })}>Radšej {tentoDen.nazov}</button>{/if}</p>
		{:else if dalsiDen}<p class="predvecer">Omša večer už platí na ďalší deň. <button class="btn sm" type="button" onclick={() => pouzi({ den: dalsiDen, predvecer: true })}>{dalsiDen.nazov}</button></p>{/if}
		{#if !neslavi}
			<section class="citania" aria-label="Čo sa číta">
				{#if typ === 'omsa'}
					<div class="f"><label for="sada">Čítania</label>
						<select id="sada" value={tato} onchange={vyberSadu}>
							{#each omse as o (klucDna(o.d))}{#if omse.length > 1}<optgroup label={o.d === den ? 'Z tohto dňa' : datum(o.d.d)}>{#each o.l as s (s.i)}<option value="{klucDna(o.d)}|{s.i}">{s.meno}</option>{/each}</optgroup>
								{:else}{#each o.l as s (s.i)}<option value="{klucDna(o.d)}|{s.i}">{s.meno}</option>{/each}{/if}{/each}
							<option value="iny">Z iného dňa…</option>
						</select>
					</div>
					{#if inyDen}<PoleDna id="denc" zoznam="dnic" label="Z ktorého dňa" text="" {dni} {dnes} placeholder="6. 1. alebo Traja králi" vybral={(x) => nastavSadu(x, -1)} bind:vstup={poleCitani} />{/if}
				{/if}
				<ul>
					{#each citania as c (c.m)}
						<li><span>{c.meno}</span>{#if c.riadok}<button class="lnk" type="button" onclick={() => otvorVyber(c.m, 'biblia')} title="Vymeniť">{c.t}</button>{:else}<b>{c.t}</b>{/if}</li>
					{/each}
					<li><a class="lnk" href={kbs(denCitani.d)} target="_blank" rel="noreferrer">Kalendár KBS</a></li>
				</ul>
			</section>
		{/if}
		{#if citaniaDna === null && !neslavi}<p class="fakty bezc">Čítania z kalendára KBS sa teraz nenačítali.{biblia ? ' Zatiaľ sú z Biblie, na tých istých miestach.' : ''}</p>{/if}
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
					{@const co = coRiadka(x)}
					{@const piesen = x.druh === 'piesen' || x.druh === 'jks' || x.druh === 'prazdne'}
					<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a row the arrows walk) -->
					<li class="rd {x.druh}" class:slaby={!piesen} data-m={x.miesto} tabindex={x.miesto === akt ? 0 : -1} aria-current={x.miesto === akt ? 'true' : undefined}
						onclick={(e) => { if (!(e.target as HTMLElement).closest('.vyberac, button')) { riadok = x.miesto; if (vyber && vyber.miesto !== x.miesto) vyber = null; } }} onkeydown={(e) => klavesRiadka(e, x)}>
						<span class="kde">{x.nazov}</span>
						<div class="co">
							<div class="tit"><b>{x.t || (x.druh === 'vlastny' ? 'Vlastný text' : '')}</b>{#if x.a}{' '}<span class="aut">{x.a}</span>{/if}{#if x.naKontrolu}{' '}<span class="mk bez">bez kontroly</span>{/if}</div>
							{#if x.preco.length}<div class="preco">{x.preco.join(' · ')}</div>{/if}
							{#if x.varovanie}<div class="var">{x.varovanie}</div>{/if}
							{#if x.druh === 'vlastny' && !x.text && vyber?.miesto !== x.miesto}<div class="preco">Zatiaľ prázdny, na plátno nepôjde.</div>{/if}
							{#if (x.modlitba || x.odkaz || x.text) && !(vyber?.miesto === x.miesto && vyber.co === 'vlastny')}<Slova {x} />{/if}
						</div>
						<span class="ton">{#if x.k}<span class="key-i" title={x.pk && x.pk !== x.k ? `zapísaná v ${x.pk}` : 'tónina piesne'}>{x.k}</span>{:else if x.druh === 'piesen'}<span class="aut">bez tóniny</span>{/if}</span>
						<span class="akcie">
							{#if l.length > 1}
								<button class="btn sm ik" type="button" tabindex="-1" aria-label="Posunúť vyššie: {x.nazov}" title="Vyššie (Alt ↑)" disabled={x === l[0]} onclick={() => posun(x.miesto, -1)}>↑</button>
								<button class="btn sm ik" type="button" tabindex="-1" aria-label="Posunúť nižšie: {x.nazov}" title="Nižšie (Alt ↓)" disabled={x === l.at(-1)} onclick={() => posun(x.miesto, 1)}>↓</button>
							{/if}
							{#if x.mozno}<button class="btn sm" type="button" tabindex="-1" onclick={() => ina(x.miesto)}>Iná</button>{/if}
							{#if co}<button class="btn sm" type="button" tabindex="-1" onclick={() => (vyber?.miesto !== x.miesto || vyber.pridat ? otvorVyber(x.miesto, co) : co === 'vlastny' ? hotovyText() : (vyber = null))}>{co !== 'vlastny' ? 'Vybrať' : vyber?.miesto === x.miesto ? 'Hotovo' : 'Upraviť'}</button>{/if}
							<button class="btn sm ik" type="button" tabindex="-1" aria-label="Vynechať {x.nazov}" title="Vynechať (Del)" onclick={() => vynechaj(x.miesto)}><Close width="15" height="15" aria-hidden="true" /></button>
						</span>
						{#if vyber?.miesto === x.miesto && vyber.co === 'vlastny' && koncept}
							<!-- svelte-ignore a11y_no_static_element_interactions (Escape closes it, Ctrl+S saves the programme) -->
							<div class="vyberac pis" onfocusout={uloz} onkeydown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hotovyText(); } }}>
								<div class="f"><label for="vt">Názov</label><input id="vt" bind:value={koncept.t} oninput={pise} maxlength="60" autocomplete="off" placeholder="Zamyslenie" /></div>
								<div class="f"><label for="vp">Predloha</label>
									<select id="vp" value="" onchange={(e) => { const i = e.currentTarget.value; e.currentTarget.value = ''; if (i) vlozPredlohu(PREDLOHY[Number(i)]); }}>
										<option value="">Vložiť predlohu</option>
										<optgroup label="Prosby">{#each PROSBY as p, i}<option value={i}>{p.t}</option>{/each}</optgroup>
										<optgroup label="Zamyslenie">{#each ZAMYSLENIA as p, i}<option value={PROSBY.length + i}>{p.t}</option>{/each}</optgroup>
									</select>
								</div>
								<div class="f cele"><label for="vx">Text</label><textarea id="vx" rows="9" bind:value={koncept.text} oninput={pise} maxlength="8000"></textarea>
									<span class="help">Prázdny riadok je nová snímka. „R.:“ na začiatku riadka hovorí ľud, „K.:“ kňaz alebo lektor.</span></div>
								<div class="f cele"><label for="vz">Odkiaľ to je</label><input id="vz" bind:value={koncept.zdroj} oninput={pise} maxlength="80" autocomplete="off" placeholder="napr. Mt 5, 3-12 alebo svätý Augustín" />
									<span class="help">Na plátne je to malým vpravo dole.</span></div>
								<button class="btn" type="button" onclick={hotovyText}>Hotovo</button>
							</div>
						{:else if vyber?.miesto === x.miesto && vyber.co !== 'vlastny'}
							{@const [pole, meno, zoz] = HLADA[vyber.co]}
							<div class="vyberac">
								<div class="field"><Search width="17" height="17" aria-hidden="true" />
									<input bind:value={vq} oninput={() => (vi = 0)} onkeydown={klavesVyberu} autocomplete="off" role="combobox" aria-expanded="true" aria-controls="vl" aria-activedescendant="v{vi}"
										placeholder={pole} aria-label={meno} />
									{#if vyber.co === 'biblia' && preklady.length > 1}<select class="preklad" aria-label="Preklad Biblie" bind:value={preklad}>{#each preklady as p (p.k)}<option value={p.k}>{p.meno}</option>{/each}</select>{/if}
								</div>
								<!-- svelte-ignore a11y_click_events_have_key_events (the field listens) -->
								<ul id="vl" role="listbox" aria-label={zoz}>
									{#if vyber.co !== 'piesen'}
										{#each slovne as s, i (s.kluc)}
											<li role="option" id="v{i}" aria-selected={i === vi} onmousedown={(e) => e.preventDefault()} onclick={() => vezmi(i)}><span><b>{s.t}</b>{#if s.a}{' '}<span class="aut">{s.a}</span>{/if}<small>{s.popis}</small></span></li>
										{:else}<li class="nie">{vyber.co === 'modlitba' ? 'Takú modlitbu tu nemám.' : vyber.co === 'desiatok' ? 'Také tajomstvo ruženec nemá.' : !vq.trim() ? 'Napíš miesto v Biblii alebo slová, ktoré tam sú.' : najdene.q === vq.trim() || !biblia ? 'V Biblii nič také nie je.' : 'Hľadám…'}</li>{/each}
									{:else}
										{#each piesneOk as { k, preco, zle }, i (k.id)}
											<li role="option" id="v{i}" aria-selected={i === vi} onmousedown={(e) => e.preventDefault()} onclick={() => vezmi(i)}>
												<span><b>{k.t}</b> <span class="aut">{k.a}</span><small class:zle>{preco}</small></span>{#if k.k}<span class="key-i">{k.k}</span>{/if}
											</li>
										{:else}<li class="nie">{vq.trim() ? 'V spevníku ani v JKS nič také nie je.' : vyber.pridat ? 'Napíš názov, interpreta alebo číslo JKS.' : 'Na toto miesto spevník vhodnú pieseň nemá. Napíš názov alebo číslo JKS.'}</li>{/each}
									{/if}
								</ul>
								{#if vyber.co === 'biblia' && !vyber.pridat && x.druh === 'slovo'}
									<!-- svelte-ignore a11y_no_static_element_interactions (Escape closes the picker, Ctrl+S saves) -->
									<div class="f zdrojr" onkeydown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); vyber = null; naRiadok(x.miesto); } if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); }}>
										<label for="vz">Vpravo dole na plátne</label><input id="vz" value={zdrojRiadka(x)} oninput={(e) => nastavZdroj(x, e.currentTarget.value)} maxlength="80" autocomplete="off" placeholder="nič" />
									</div>
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ol>
			<p class="pod">
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'piesen', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať pieseň</button>
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'modlitba', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať modlitbu</button>
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'biblia', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať z Biblie</button>
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'desiatok', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať desiatok</button>
				<button class="btn sm" type="button" onclick={() => akt && otvorVyber(akt, 'vlastny', true)}><Plus width="15" height="15" aria-hidden="true" />Pridať vlastný text</button>
				{#each vynechane as m (m.miesto)}<button class="btn sm" type="button" onclick={() => vratMiesto(m.miesto)}><Undo width="15" height="15" aria-hidden="true" />Vrátiť: {m.nazov}</button>{/each}
				{#if zmenene(u)}<button class="btn sm" type="button" onclick={() => { odznova(() => {}, 'Program je znova celý z návrhu.'); naRiadok(); }}>Navrhnúť odznova</button>{/if}
				{#if u.poradie.length}<button class="btn sm" type="button" onclick={() => { u = podrz({ ...u, poradie: [] }, l); }}><Undo width="15" height="15" aria-hidden="true" />Zvyčajné poradie</button>{/if}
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
				<span class="klavesy"><span><kbd>medzera</kbd> iná</span><span><kbd>↵</kbd> vybrať</span><span><kbd>Alt ↑↓</kbd> posunúť</span></span>
			{/if}
		</form>
		{@render children?.()}
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
