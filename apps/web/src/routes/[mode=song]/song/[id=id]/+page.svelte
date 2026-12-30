<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { isChordLine, isRoleLine, transposeContent } from '@partsheet/engine';
	import Header from '#lib/components/Header.svelte';
	import Difficulty from '#lib/components/Difficulty.svelte';
	import Tag from '#lib/components/Tag.svelte';
	import SongNav from '#lib/components/SongNav.svelte';
	import NotesView from '#lib/components/NotesView.svelte';
	import AutoScroll from '#lib/components/AutoScroll.svelte';
	import { tempoBand } from '#lib/notes/tempo.ts';
	import { INSTRUMENTS, type InstrumentName } from '#lib/components/Icon.ts';
	import { keyOf, normalSteps, stepsTo } from '#lib/key.ts';
	import { prefs, savePrefs, setTranspose, stepTextScale } from '#lib/prefs.svelte.ts';
	import { fitSize, longestLine, wrapSheet } from '#lib/fit.ts';
	import { offline } from '#lib/offline.svelte.ts';
	import { neighbours, recalledList, rememberList, type SongList } from '#lib/songList.ts';
	import { swipe, type SwipeTo } from '#lib/swipe.ts';
	import { waiting } from '#lib/kontrola.ts';
	import { wide } from '#lib/wide.ts';
	import { canKeepAwake, keepAwake } from '#lib/wakeLock.ts';
	import Eye from '~icons/iconoven/eye';
	import YouTube from '~icons/simple-icons/youtube';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, params }: PageProps = $props();
	const s = $derived(data.song);
	// the same song with fresh data (someone saved something) is not another song: what was picked here stays
	const id = $derived(s.id);
	const altSources = $derived(data.sources.filter((src) => src.content.trim() !== s.content.trim()));
	// always open the user's primary working version first; book sources are one click away
	let pickedSource = $derived.by(() => (void id, ''));
	const shownSource = $derived(altSources.find((src) => src.source === pickedSource) ?? null);
	const baseContent = $derived(shownSource ? shownSource.content : s.content);
	const stanzas = $derived((shownSource ? shownSource.content.split('\n').filter((l) => !isChordLine(l)).join('\n') : s.lyrics).split(/\n{2,}/));
	const chords = $derived(params.mode === 'chords');

	// the list the song was opened from; without one, the whole library
	// a list that came with the address (a songbook link) is there from the server's first paint
	let list = $state<SongList | null>(untrack(() => data.list));
	let fromList = $state<HTMLElement>();
	// and wins over the one this tab kept
	$effect(() => { if (data.list) { rememberList(data.list); list = data.list; } });
	onMount(() => { list ??= recalledList(); });
	// the side list scrolls itself, not the page, so the song you are on is in its middle
	$effect(() => {
		const cur = fromList?.querySelector<HTMLElement>('[aria-current]');
		if (fromList && cur) fromList.scrollTop = cur.offsetTop - fromList.clientHeight / 2;
	});
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');
	const around = $derived(neighbours(list, s.id) ?? data.around);
	const inList = $derived(!!list?.songs.some((x) => x.id === s.id));

	// transposition is kept per song in this browser, so a song opens again in the key you play it in;
	// in a songbook that keeps a key for the song it opens in that key, and − and + then move only this song
	// until another one opens or the songbook gets another key
	const book = $derived(inList ? list?.book : undefined);
	const bookKey = $derived(book ? (list?.songs.find((x) => x.id === s.id)?.key ?? null) : null);
	const bookSteps = $derived(bookKey ? stepsTo(baseContent, bookKey) : null);
	let moved = $derived.by(() => (void id, void bookKey, 0));
	const steps = $derived(bookSteps === null ? (prefs.transpose[s.id] ?? 0) : normalSteps(bookSteps + moved));
	const content = $derived(steps ? transposeContent(baseContent, steps) : baseContent);
	const key = $derived(keyOf(baseContent, steps));
	const setSteps = (to: number) => (bookSteps === null ? setTranspose(s.id, to) : (moved = normalSteps(to - bookSteps)));
	const shift = (by: number) => setSteps(steps + by);
	// the songbook's owner keeps the key shown now as the songbook's key; the list in this tab may come from before a
	// sign-out, so the button also needs a signed-in person, and the server checks again
	const canSave = $derived(!!book?.editable && data.signedIn && !!key && key !== bookKey);
	let saveError = $derived.by(() => (void id, ''));
	const save: Parameters<typeof enhance>[1] = () => {
		saveError = '';
		// the answer may come after another song opened
		const id = s.id;
		return async ({ result }) => {
			if (result.type === 'success' && list && typeof result.data?.key === 'string') {
				const saved = result.data.key;
				list = { ...list, songs: list.songs.map((x) => (x.id === id ? { ...x, key: saved } : x)) };
				rememberList(list);
			} else if (s.id === id) saveError = result.type === 'failure' && typeof result.data?.error === 'string' ? result.data.error : 'Tóninu sa nepodarilo uložiť, skús znova.';
		};
	};
	// ticked: nobody has to look at the song any more
	const checked = $derived(!s.needsReview && !waiting(s));
	// off until the page's script runs: a tick before that would not be saved
	let checking = $state(true);
	onMount(() => (checking = false));
	let checkError = $derived.by(() => (void id, ''));
	const check: Parameters<typeof enhance>[1] = ({ formElement }) => {
		checking = true;
		checkError = '';
		return async ({ result, update }) => {
			// the page loads again either way, so the box shows what the database has; ?text keeps it on this page,
			// not on Kontrola s videom, which a song with unsure words opens by itself
			const here = new URL(location.href);
			if (result.type === 'success' && !here.searchParams.has('text')) {
				here.searchParams.set('text', '');
				await goto(here, { replace: true, reset: false, refreshAll: true });
			} else await update({ reset: false });
			checking = false;
			if (result.type === 'success') return;
			// the box was ticked by hand; the song did not change, so put it back
			const box = formElement.querySelector('input');
			if (box) box.checked = checked;
			checkError = result.type === 'failure' && typeof result.data?.error === 'string' ? result.data.error : 'Kontrolu sa nepodarilo uložiť, skús znova.';
		};
	};
	const href = (id: number) => `/${params.mode}/song/${id}`;
	// a tag opens the library with only the songs that carry it
	const tagOnly = (tag: string) => `/${params.mode}?${new URLSearchParams({ tag })}`;
	const go = (to: SwipeTo) => {
		const target = to === 'next' ? around?.next : around?.prev;
		if (target) goto(href(target.id));
	};

	$effect(() => (prefs.keepAwake ? keepAwake() : undefined));

	// chord sheet size: the chosen size, shrunk to the screen width when that is on (see lib/fit.ts)
	const CHORD_PX = 17;
	let boxWidth = $state(0);
	let charWidth = $state(0);
	$effect(() => {
		if (!chords || charWidth) return;
		// the width of one monospace character per px of font size, measured once the font has loaded
		document.fonts.ready.then(() => {
			const probe = Object.assign(document.createElement('pre'), { textContent: 'x'.repeat(40) });
			probe.style.cssText = 'position:absolute;visibility:hidden;font:400 100px var(--mono);white-space:pre';
			document.querySelector('.ps')?.append(probe);
			charWidth = probe.getBoundingClientRect().width / 4000;
			probe.remove();
		});
	});
	const columns = $derived(longestLine(content));
	const chosenPx = $derived(CHORD_PX * prefs.textScale);
	// a long line shrinks to at most three quarters of the chosen size; what still does not fit breaks instead
	const chordPx = $derived(prefs.fitWidth ? fitSize(columns, boxWidth, charWidth, chosenPx, Math.min(chosenPx, Math.max(10, chosenPx * 0.75))) : chosenPx);
	const wrapAt = $derived(prefs.fitWidth && boxWidth && charWidth ? Math.floor(boxWidth / (charWidth * chordPx) + 1e-6) : 0);
	const sheetLines = $derived(wrapAt && columns > wrapAt ? wrapSheet(content, wrapAt, isChordLine) : content.split('\n'));

	// "2026-07-24 20:54:41" as "24. 7. 2026"
	const day = (d: string) => d.slice(0, 10).split('-').map(Number).reverse().join('. ');
	const instruments = $derived(s.instruments.map((name) => INSTRUMENTS[name as InstrumentName] ?? [name, null]));

	let panel = $state(false);
	const awakeSupported = canKeepAwake();

	const onkeydown = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, textarea, select, [role="tablist"]')) return;
		if (e.key === 'ArrowLeft') go('prev');
		else if (e.key === 'ArrowRight') go('next');
		else if (chords && (e.key === '+' || e.key === '=')) shift(1);
		else if (chords && e.key === '-') shift(-1);
		else return;
		e.preventDefault();
	};

	const onTabKey = (e: KeyboardEvent) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
		const keys = ['', ...altSources.map((x) => x.source)];
		const at = Math.max(0, keys.indexOf(pickedSource));
		const next = e.key === 'Home' ? 0 : e.key === 'End' ? keys.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
		pickedSource = keys[next]!;
		const tabs = (e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]');
		tabs[next]?.focus();
		e.preventDefault();
		e.stopPropagation();
	};
</script>

<svelte:head><title>{s.title}, {SITE.nazov}</title></svelte:head>
<svelte:window {onkeydown} />

<Header mode={params.mode} />
{#if prefs.navBar && around}<SongNav {around} {href} />{/if}
<div class="shell song">
	<aside class="from">
		{#if list?.back && inList}<a class="btn sm" href={list.back}>Späť do spevníka</a>
		{:else}<a class="btn sm" href="/{params.mode}{around?.search ?? ''}">Späť do knižnice</a>{/if}
		{#if wide.current && list && (inList || !list.back)}
			<h2>{list.title ?? (list.q ? `Slovo „${list.q}“` : list.search ? 'Vybrané piesne' : 'Knižnica')}</h2>
			<p class="when">{list.songs.length} {n(list.songs.length)}</p>
			<ul class="list flat" bind:this={fromList}>
				{#each list.songs as x (x.id)}
					<li aria-current={x.id === s.id || undefined}><a href={href(x.id)}><span class="t">{x.title}</span>{#if x.artist}<span class="s">{x.artist}</span>{/if}</a></li>
				{/each}
			</ul>
		{/if}
	</aside>
	<main>
		<article class="sheet song-page" use:swipe={go}>
			<span class="holes"></span>
			<h1>{s.title}</h1>
			<p class="by">{s.artist ?? 'bez interpreta'}{#if s.category}<span class="cat">, {s.category}</span>{/if}</p>
			{#if s.needsReview || s.original || s.originalTitle || s.dark}
				<div class="dv">
					{#if s.needsReview}<span class="mk bez">bez kontroly</span>{/if}
					{#if s.dark}<span class="mk">Dark</span>{/if}
					{#if s.originalTitle}<span class="org">Originál: <b>{s.originalTitle}</b>{#if s.originalArtist}{` – ${s.originalArtist}`}{/if}</span>{/if}
					{#if s.original}<a class="btn sm orig" href={s.original} target="_blank" rel="noopener">Pozrieť originál</a>{/if}
				</div>
			{/if}
			{#if chords && s.chordChecks?.length}
				<details class="checks">
					<summary>Akordy dal import z originálu, miest na kontrolu: {s.chordChecks.length}</summary>
					<ul>{#each s.chordChecks as c}<li>{c}</li>{/each}</ul>
				</details>
			{/if}
			<div class="meta">
				<Difficulty level={s.difficulty} label />
				{#if s.nsfw}<span class="nsfw">18+</span>{/if}
				{#if !s.public}<span class="mk">súkromná</span>{/if}
				{#if chords && s.capo}<span>capo {s.capo}</span>{/if}
				<span class="tgs">{#each s.tags as t}<Tag name={t.name} color={t.color} href={tagOnly(t.name)} />{/each}</span>
			</div>
			<div class="tools">
				{#if chords}
					<div class="key" role="group" aria-label="Tónina">
						<button class="btn sq" onclick={() => shift(-1)} aria-label="O poltón nižšie" title="O poltón nižšie (−)">−</button>
						<span class="now"><small>Znie v</small><b>{key ?? '–'}</b>{#if steps}<small class="num">{steps > 0 ? `+${steps}` : steps}</small>{/if}</span>
						<button class="btn sq" onclick={() => shift(1)} aria-label="O poltón vyššie" title="O poltón vyššie (+)">+</button>
						{#if steps}<button class="btn sm" onclick={() => setSteps(0)}>Pôvodná</button>{/if}
						{#if bookKey && key !== bookKey}<button class="btn sm" onclick={() => setSteps(bookSteps ?? 0)}>Ako v spevníku ({bookKey})</button>{/if}
						{#if book && canSave}
							<form method="POST" action="?/tonina" use:enhance={save}>
								<input type="hidden" name="spevnik" value={book.id} />
								<input type="hidden" name="steps" value={steps} />
								<button class="btn sm">Uložiť {key} do spevníka</button>
							</form>
						{/if}
						{#if saveError}<p class="err" role="alert">{saveError}</p>{/if}
					</div>
				{/if}
				<AutoScroll song={s.id} />
				{#if data.editable && s.public}
					<!-- whoever may edit the song ticks it checked here, without the editor -->
					<form class="checked" method="POST" action="?/kontrola&text" use:enhance={check}>
						<label><input type="checkbox" name="checked" {checked} disabled={checking} onchange={(e) => e.currentTarget.form?.requestSubmit()} /> Skontrolovaná</label>
						{#if checkError}<p class="err" role="alert">{checkError}</p>{/if}
					</form>
				{/if}
				{#if data.editable}<a class="btn edit" href="/chords/song/{s.id}/upravit">Upraviť</a>{/if}
				{#if data.signedIn && params.mode === 'lyrics'}<a class="btn slajdy" href="/lyrics/song/{s.id}/slajdy">Slajdy</a>{/if}
				<button class="btn sq aa" onclick={() => (panel = !panel)} aria-expanded={panel} aria-controls="zobrazenie" title="Zobrazenie">Aa</button>
			</div>
			{#if panel}
				<div class="view" id="zobrazenie">
					<b>Zobrazenie</b>
					<div class="size" role="group" aria-label="Veľkosť písma">
						<span>Písmo</span>
						<button class="btn sq" onclick={() => stepTextScale(-1)} aria-label="Menšie písmo">A−</button>
						<span class="num">{Math.round(prefs.textScale * 100)} %</span>
						<button class="btn sq" onclick={() => stepTextScale(1)} aria-label="Väčšie písmo">A+</button>
					</div>
					{#if chords}
						<label><input type="checkbox" bind:checked={prefs.fitWidth} onchange={savePrefs} /> Dlhé riadky zmestiť na displej (zmenšiť, inak zalomiť)</label>
					{/if}
					<label><input type="checkbox" bind:checked={prefs.navBar} onchange={savePrefs} /> Lišta Predošlá a Ďalšia hore</label>
					<label class:off={!awakeSupported}>
						<input type="checkbox" bind:checked={prefs.keepAwake} onchange={savePrefs} disabled={!awakeSupported} />
						Displej nezhasne, kým je pieseň otvorená
					</label>
					{#if !awakeSupported}<p class="when">Tento prehliadač to nevie. Na iPhone treba iOS 16.4 alebo novší.</p>{/if}
					<p class="when">Prstom doľava ďalšia pieseň, doprava predošlá.</p>
					{#if !data.signedIn}<p class="when"><a class="lnk" href="/prihlasenie?spat={encodeURIComponent(`/chords/song/${s.id}/upravit`)}">Prihlás sa</a> a môžeš piesne upravovať.</p>{/if}
					{#if offline.total}
						<p class="when">
							{offline.running ? `Ukladám spevník do telefónu: ${offline.saved} z ${offline.total} piesní.` : offline.saved < offline.total ? `Zo spevníka je v telefóne ${offline.saved} z ${offline.total} piesní.` : `V telefóne je ${offline.saved} z ${offline.total} piesní, otvoria sa aj bez signálu.`}
							{#if offline.failed}Posledné sťahovanie sa nedokončilo, skúsi sa znova pri ďalšom otvorení.{/if}
						</p>
					{/if}
				</div>
			{/if}
			{#if altSources.length && (chords || params.mode === 'lyrics')}
				<div class="src-bar">
					<div class="seg src-tabs" role="tablist" aria-label="Verzia piesne" tabindex="-1" onkeydown={onTabKey}>
						<button type="button" role="tab" aria-selected={!shownSource} onclick={() => (pickedSource = '')}>Naša verzia</button>
						{#each altSources as src}
							<button type="button" role="tab" aria-selected={pickedSource === src.source} onclick={() => (pickedSource = src.source)}>Zdroj: {src.source}</button>
						{/each}
					</div>
					{#if shownSource}
						<p class="src-note">
							Originál zo zdroja <b>{shownSource.source}</b>{#if shownSource.artist}, {shownSource.artist}{/if}{#if shownSource.capo}, capo {shownSource.capo}{/if}.
							{#if data.editable} <a class="lnk" href="/chords/song/{s.id}/upravit">Porovnať v editore</a>{/if}
						</p>
					{/if}
				</div>
			{/if}
			{#if chords}
				<div class="fitbox" bind:clientWidth={boxWidth}>
					<pre style="font-size:{chordPx}px">{#each sheetLines as line, i}{#if isChordLine(line)}<b>{line}</b>{:else if isRoleLine(line, sheetLines[i - 1])}<strong class="role">{line}</strong>{:else}{line}{/if}{'\n'}{/each}</pre>
				</div>
			{:else if params.mode === 'lyrics'}
				<div class="lyr" style="font-size:{21 * prefs.textScale}px">{#each stanzas as st}<p>{#each st.split('\n') as l, i}{#if i}<br />{/if}{#if isRoleLine(l, i ? 'x' : '')}<strong class="role">{l}</strong>{:else}{l}{/if}{/each}</p>{/each}</div>
			{:else if data.notes}
				<NotesView notes={data.notes} title={s.title} myPart={data.myPart} editHref={data.editable ? `/notes/song/${s.id}/noty` : null} />
			{:else}
				<div class="no-notes">
					<p class="big">Noty k tejto piesni zatiaľ nie sú.</p>
					{#if data.editable}
						<p class="when">Môžeš ich napísať v editore nôt. Akordy pieseň už má.</p>
						<p class="go"><a class="btn pri" href="/notes/song/{s.id}/noty">Napísať noty</a></p>
					{:else}
						<p class="when">Kým ich niekto pridá, prepni na Akordy klávesom 2.</p>
					{/if}
				</div>
			{/if}
		</article>
	</main>
	{#if wide.current}<aside class="about">
		<h2>O piesni</h2>
		<dl>
			<div><dt>Interpret</dt><dd>{s.artist ?? 'bez interpreta'}</dd></div>
			{#if s.category}<div><dt>Kategória</dt><dd><a class="lnk" href="/{params.mode}?kategoria={encodeURIComponent(s.category)}">{s.category}</a></dd></div>{/if}
			{#if data.sources.length}<div><dt>Zdroj z knihy</dt><dd>{data.sources.map((x) => x.source).join('; ')}</dd></div>{/if}
			{#if s.tempo}<div><dt>Tempo</dt><dd><a class="lnk" href="/{params.mode}?tempo={tempoBand(s.tempo).id}" title="Piesne s takým tempom">{tempoBand(s.tempo).label}</a>, <span class="num">{s.tempo}</span> úderov za minútu</dd></div>{/if}
			{#if s.difficulty}<div><dt>Obtiažnosť</dt><dd><Difficulty level={s.difficulty} label /></dd></div>{/if}
			{#if instruments.length}
				<div><dt>Nástroje</dt><dd class="instr">{#each instruments as [label, Icon]}<span>{#if Icon}<Icon width="17" height="17" aria-hidden="true" />{/if}{label}</span>{/each}</dd></div>
			{/if}
			{#if chords && (s.capo || s.capoAlt)}<div><dt>Capo</dt><dd>{s.capo || 'bez capa'}{s.capoAlt ? `, inak ${s.capoAlt}` : ''}</dd></div>{/if}
			{#if s.tags.length}<div><dt>Tagy</dt><dd class="tgs">{#each s.tags as t}<Tag name={t.name} color={t.color} href={tagOnly(t.name)} />{/each}</dd></div>{/if}
			{#if data.hodiSa && SITE.duchovne}<div><dt>Zaradenie</dt><dd>{data.hodiSa.na}{#if !data.hodiSa.potvrdene}<span class="when">, určil počítač</span>{/if}{#if data.editable}{' '}<a class="lnk" href="/{params.mode}/song/{s.id}/zaradenie">Opraviť</a>{/if}</dd></div>{/if}
			{#if s.songbooks.length}<div><dt>V spevníkoch</dt><dd>{s.songbooks.join(', ')}</dd></div>{/if}
			<div><dt>Pridal</dt><dd>{s.owner ? `${s.owner}, ` : ''}<span class="num">{day(s.created)}</span></dd></div>
			{#if day(s.modified) !== day(s.created)}<div><dt>Naposledy upravené</dt><dd class="num">{day(s.modified)}</dd></div>{/if}
			<div><dt>Otvorená</dt><dd class="seen"><Eye width="17" height="17" aria-hidden="true" /><b class="num">{s.views}</b> krát</dd></div>
			<div><dt>Viditeľnosť</dt><dd>{!s.public ? 'súkromná, vidí ju len ten, kto ju pridal, a správca' : s.dark ? 'Dark, len pre prihlásených' : s.needsReview ? 'bez kontroly, vidí ju každý' : 'pre všetkých'}</dd></div>
		</dl>
		{#if s.youtube}<a class="btn wide" href={s.youtube} target="_blank" rel="noopener noreferrer"><YouTube width="18" height="18" aria-hidden="true" class="yt" />Pozrieť na YouTube</a>{/if}
		{#if s.youtube && data.editable}<a class="btn wide" href="/{params.mode}/song/{s.id}/kontrola">Kontrola s videom</a>{/if}
	</aside>{/if}
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
