<script lang="ts">
	// The notes editor: the ABC text is the source and the staff draws it. A click on a note selects its characters,
	// then the buttons or Alt with the arrows move it by a semitone (Shift: an octave), make it shorter or longer, or a
	// rest. "Len osnova" hides the text for whoever does not read ABC. A recording fills the text with a draft.
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Staff from '#lib/notes/Staff.svelte';
	import { noteAt, restNote, shiftNote, stretchNote, type Edited, type Range } from '#lib/notes/edit.ts';

	let { id, title, youtube, abc: start, saved, savedAt = null, source: startSource = '', fromRecording, error = null }: {
		id: number; title: string; youtube: string | null; abc: string | null; saved: boolean; savedAt?: string | null; source?: string;
		fromRecording: boolean; error?: string | null;
	} = $props();

	const blank = untrack(() => `X:1\nT:${title}\nM:4/4\nL:1/8\nK:C\n`);
	let text = $state(untrack(() => start ?? blank));
	let range = $state<Range | null>(null);
	let onlyStaff = $state(false);
	let source = $state(untrack(() => startSource));
	let saving = $state(false);
	let form: HTMLFormElement;
	let area = $state<HTMLTextAreaElement>();

	const picked = $derived(range ? text.slice(range.start, range.end).replace(/"[^"]*"/g, '').trim() : '');
	const isNote = $derived(/^[_^=]*[A-Ga-g]/.test(picked));
	const pick = (r: Range) => {
		range = r;
		area?.setSelectionRange(r.start, r.end);
	};
	const apply = async (edit: (abc: string, r: Range) => Edited | null) => {
		if (!range) return;
		const out = edit(text, range);
		if (!out) return;
		text = out.abc;
		range = out.range;
		// the caret stays on the edited note only once the textarea holds the new text
		await tick();
		area?.setSelectionRange(out.range.start, out.range.end);
	};
	const ACTIONS = {
		up: [(a: string, r: Range) => shiftNote(a, r, 1), 'o poltón ↑', 'Alt ↑'],
		down: [(a: string, r: Range) => shiftNote(a, r, -1), 'o poltón ↓', 'Alt ↓'],
		octaveUp: [(a: string, r: Range) => shiftNote(a, r, 12), 'oktáva ↑', 'Alt Shift ↑'],
		octaveDown: [(a: string, r: Range) => shiftNote(a, r, -12), 'oktáva ↓', 'Alt Shift ↓'],
		shorter: [(a: string, r: Range) => stretchNote(a, r, -1), 'kratšia', 'Alt ←'],
		longer: [(a: string, r: Range) => stretchNote(a, r, 1), 'dlhšia', 'Alt →'],
		rest: [restNote, 'pomlčka', 'Alt Delete']
	} as const;
	type Action = keyof typeof ACTIONS;
	const KEYS: Record<string, Action> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'shorter', ArrowRight: 'longer', Delete: 'rest', Backspace: 'rest' };

	const onkeydown = (e: KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); form.requestSubmit(); return; }
		if (!e.altKey) return;
		let a = KEYS[e.key];
		if (!a) return;
		// from the keyboard: the note at the caret in the text, or none (Alt+← is not the browser's Back here)
		if (e.target === area && area) {
			e.preventDefault();
			range = noteAt(text, area.selectionStart);
		}
		if (!range) return;
		if (e.shiftKey && a === 'up') a = 'octaveUp';
		if (e.shiftKey && a === 'down') a = 'octaveDown';
		e.preventDefault();
		apply(ACTIONS[a][0]);
	};

	// --- a recording: spevnik-audio on asus, 3 to 5 minutes; the job id waits in this browser, so a reload goes on
	const JOB = `partsheet.notesJob.${untrack(() => id)}`;
	// a draft that arrived waits here with its fixes until it is saved or thrown away, so a reload does not lose it;
	// it remembers which saved notes it was made over, and is dropped once someone saved newer ones (another tab)
	const DRAFT = `partsheet.notesDraft.${untrack(() => id)}`;
	const madeOver = untrack(() => savedAt ?? '');
	let restored = $state(false);
	$effect(() => {
		if (source !== 'nahravka') return;
		try { localStorage.setItem(DRAFT, JSON.stringify({ base: madeOver, abc: text })); } catch { /* lasts until reload */ }
	});
	const dropDraft = () => {
		try { localStorage.removeItem(DRAFT); } catch { /* nothing kept */ }
		text = start ?? blank;
		source = '';
		range = null;
		restored = false;
	};
	let link = $state(untrack(() => youtube ?? ''));
	let file = $state<FileList>();
	let job = $state<string | null>(null);
	let status = $state<{ label: string; step: number; total: number; position: number } | null>(null);
	let jobError = $state('');
	let showRecording = $state(untrack(() => fromRecording || !start || startSource === 'nahravka'));
	const base = $derived(`/notes/song/${id}/noty/nahravka`);

	async function poll() {
		if (!job) return;
		const res = await fetch(`${base}?job=${job}`).catch(() => null);
		const s = res?.ok ? await res.json() : { state: 'error', error: 'Partsheet sa nevie spýtať na stav nahrávky.' };
		if (s.state === 'done') {
			text = s.abc;
			source = 'nahravka';
			range = null;
			stop();
		} else if (s.state === 'error') {
			jobError = s.error;
			stop();
		} else {
			status = s;
			setTimeout(poll, 3000);
		}
	}
	function stop() {
		job = null;
		status = null;
		try { localStorage.removeItem(JOB); } catch { /* nothing kept */ }
	}
	async function listen() {
		jobError = '';
		const body = new FormData();
		if (file?.[0]) body.set('file', file[0]);
		else body.set('url', link.trim());
		const res = await fetch(base, { method: 'POST', body }).catch(() => null);
		const r = res ? await res.json().catch(() => ({ error: `HTTP ${res.status}` })) : { error: 'Partsheet teraz neodpovedá.' };
		if (!r.id) { jobError = r.error ?? 'Nahrávku sa nepodarilo poslať.'; return; }
		job = r.id;
		status = { label: 'Čakám vo fronte', step: 0, total: 6, position: 0 };
		try { localStorage.setItem(JOB, r.id); } catch { /* lasts until reload */ }
		poll();
	}
	onMount(() => {
		try { job = localStorage.getItem(JOB); } catch { job = null; }
		let draft: { base?: string; abc?: string } | null = null;
		try { draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null'); } catch { draft = null; }
		if (draft && draft.base !== madeOver) { try { localStorage.removeItem(DRAFT); } catch { /* nothing kept */ } draft = null; }
		if (draft?.abc && !job && !error) { text = draft.abc; source = 'nahravka'; restored = showRecording = true; }
		if (job) { showRecording = true; status = { label: 'Pýtam sa na stav', step: 0, total: 6, position: 0 }; poll(); }
	});
</script>

<svelte:window {onkeydown} />

<div class="ned" class:only-staff={onlyStaff}>
	<div class="opts">
		<div class="f"><span>Zobrazenie</span>
			<div class="seg" role="group" aria-label="Zobrazenie editora">
				<button type="button" aria-pressed={!onlyStaff} onclick={() => (onlyStaff = false)}>Zápis a osnova</button>
				<button type="button" aria-pressed={onlyStaff} onclick={() => (onlyStaff = true)}>Len osnova</button>
			</div>
		</div>

		<div class="f rec">
			<span class="row">Z nahrávky {#if !showRecording}<button type="button" class="btn sm" onclick={() => (showRecording = true)}>Otvoriť</button>{/if}</span>
			{#if showRecording}
				{#if status}
					<p class="when">{status.position ? `Vo fronte je pred tebou ${status.position}.` : status.label}{status.step ? ` (krok ${status.step} z ${status.total})` : ''}</p>
					<div class="bar" aria-hidden="true"><i style:width="{Math.round((100 * status.step) / Math.max(1, status.total))}%"></i></div>
					<p class="help">Trvá to 3 až 5 minút. Môžeš odísť, návrh tu počká, kým ho uložíš.</p>
				{:else}
					<input bind:value={link} placeholder="youtube.com/watch?v=…" aria-label="YouTube odkaz" inputmode="url" disabled={!!file?.length} />
					<label class="drop">alebo zvukový súbor (mp3, m4a, ogg, opus, wav, do 50 MB)
						<input type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac,.webm,.amr,.3gp" bind:files={file} />
					</label>
					<button type="button" class="btn" onclick={listen} disabled={!file?.length && !link.trim()}>Vypočuť melódiu</button>
					<p class="help">Návrh nahradí zápis vpravo, uloží sa až tlačidlom Uložiť. Býva v ňom dosť chýb, oprav ich klikaním.</p>
				{/if}
				{#if jobError}<p class="err" role="alert">{jobError}</p>{/if}
				{#if source === 'nahravka' && !status}
					<p class="when">V zápise je {restored ? 'neuložený ' : ''}návrh z nahrávky{saved ? ', uložené noty sú zatiaľ bez zmeny' : ''}.</p>
					<button type="button" class="btn sm" onclick={dropDraft}>Zahodiť návrh</button>
				{/if}
			{/if}
		</div>

		<div class="f"><span>Klávesy</span>
			<p class="help">Klikni na notu v osnove alebo daj kurzor na notu v zápise. Alt ↑ ↓ o poltón, Alt Shift ↑ ↓ o oktávu, Alt ← → kratšia a dlhšia, Alt Delete pomlčka, Ctrl S uloží.</p>
		</div>
	</div>

	<form method="POST" action="?/ulozit" class="write" bind:this={form} use:enhance={() => { saving = true; return async ({ result, update }) => {
		if (result.type === 'redirect') try { localStorage.removeItem(DRAFT); } catch { /* nothing kept */ }
		await update({ reset: false }); saving = false; }; }}>
		<div class="f"><span>Zápis</span>
			<textarea name="abc" bind:this={area} bind:value={text} oninput={() => (range = null)} spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Zápis ABC"></textarea>
		</div>
		<input type="hidden" name="source" value={source} />
		<p class="help">ABC: noty písmenami (C je stredné c, c o oktávu vyššie), dĺžka číslom v osminách, akordy v úvodzovkách, | je takt.</p>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<div class="act">
			<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'} <kbd>Ctrl S</kbd></button>
			<a class="btn" href="/notes/song/{id}">Zrušiť</a>
			{#if saved}<button class="btn" formaction="?/zmazat" formnovalidate
				onclick={(e) => { if (!confirm('Zmazať noty tejto piesne? Vrátiť sa to nedá.')) e.preventDefault(); }}>Zmazať noty</button>{/if}
		</div>
	</form>

	<section class="look" aria-label="Náhľad">
		<div class="sel">
			{#if range && isNote}
				<b>Nota {picked}</b>
				{#each Object.entries(ACTIONS) as [a, [edit, word, keys]] (a)}
					<button type="button" class="btn sm" onclick={() => apply(edit)} title={keys}>{word}</button>
				{/each}
			{:else if range}
				<span class="when">Toto nie je nota. Klikni na notu.</span>
			{:else}
				<span class="when">Klikni na notu v osnove.</span>
			{/if}
		</div>
		<Staff abc={text} label="Náhľad nôt" onpick={pick} selected={range} />
	</section>
</div>

<style>
	.ned { display: grid; grid-template-columns: 300px minmax(0, 1fr) minmax(0, 1.25fr); border: 1px solid var(--linka); background: var(--papier); }
	.ned > * { padding: 18px 20px; border-left: 1px solid var(--linka); min-width: 0; }
	.ned > .opts { border-left: 0; background: var(--stol); display: flex; flex-direction: column; gap: 18px; }
	.ned.only-staff { grid-template-columns: 300px 0 minmax(0, 1fr); }
	.ned.only-staff .write { padding: 0; border: 0; overflow: hidden; }
	.ned.only-staff .write > :not(.act) { display: none; }
	.ned.only-staff .write .act { position: fixed; left: 24px; bottom: 16px; }
	.row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
	.seg { display: inline-flex; border: 1.5px solid var(--linka); border-radius: 10px; padding: 3px; gap: 2px; background: var(--papier); }
	.seg button { height: 32px; padding: 0 12px; border: 0; border-radius: 7px; background: none; font: 400 14.5px var(--text); color: var(--toner); cursor: pointer; }
	.seg button[aria-pressed='true'] { background: var(--toner); color: var(--papier); font-weight: 700; }
	.help { font-size: 13.5px; color: var(--sivy); line-height: 1.4; }
	.rec input:not([type='file']) { min-height: 42px; }
	.drop { display: block; border: 1.5px dashed var(--sivy); border-radius: 10px; padding: 10px 12px; font-size: 14px; color: var(--sivy); cursor: pointer; }
	.drop input { display: block; margin-top: 6px; font-size: 13.5px; max-width: 100%; }
	.bar { height: 6px; background: var(--papier); border-radius: 3px; overflow: hidden; }
	.bar i { display: block; height: 100%; background: var(--noty); }
	/* beats the shared .ps .f textarea, which is sized for one line */
	.ned .write textarea { font: 400 14px/1.6 var(--mono); white-space: pre; min-height: 460px; resize: vertical; tab-size: 4; overflow-x: auto; }
	.act { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
	.sel { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-height: 34px; margin-bottom: 12px; }
	.sel b { font: 700 16px/1 var(--display); margin-right: 4px; }
	@media (max-width: 1100px) {
		.ned, .ned.only-staff { grid-template-columns: minmax(0, 1fr); }
		.ned > * { border-left: 0; border-top: 1px solid var(--linka); }
		.ned.only-staff .write .act { position: static; }
	}
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<!-- avoid-ai-design-ignore-file: CP3 — the arrows are the keys Alt ← and Alt →, not a flourish -->
