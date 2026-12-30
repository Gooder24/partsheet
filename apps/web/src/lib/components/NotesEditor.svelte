<script lang="ts">
	// The notes editor works on the staff with MuseScore's keys: click a note (or ← →), then ↑ ↓ a semitone, Ctrl ↑ ↓ an
	// octave, a letter for another pitch, 1 to 7 for its length, 0 or Delete a rest. N starts note input, where letters
	// add notes after the picked one. The ABC text stays the source; it is hidden unless someone wants to type it.
	import { flushSync, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import FromRecording from '#lib/components/FromRecording.svelte';
	import Staff from '#lib/notes/Staff.svelte';
	import {
		DURATIONS, dotLength, durationText, insertAfter, itemsOf, letterNote, neighbour, noteAt, removeItem, restNote, scaleLength,
		setLength, setTempo, shiftNote, tempoOf, type Edited, type Range
	} from '#lib/notes/edit.ts';
	import { tempoBand } from '#lib/notes/tempo.ts';
	import { barProblems, barsSummary } from '#lib/notes/bars.ts';

	let { id, title, video, abc: start, saved, error = null }: {
		id: number; title: string; /** the song's own video, offered to listen to */ video: string; abc: string | null; saved: boolean; error?: string | null;
	} = $props();

	const blank = untrack(() => `X:1\nT:${title}\nM:4/4\nL:1/8\nQ:1/4=90\nK:C\n`);
	const first = untrack(() => start ?? blank);
	let text = $state(first);
	let range = $state<Range | null>(null);
	let showText = $state(false);
	let typing = $state(false);
	// the length new notes get in note input, as MuseScore keeps it: a quarter until 3 to 7 picks another
	let value = $state<keyof typeof DURATIONS>('5');
	let saving = $state(false);
	let fromRecording = $state(false);
	let form: HTMLFormElement;
	let area = $state<HTMLTextAreaElement>();
	// undo and redo bring back the text with the note that was picked then, as MuseScore does
	type Step = { text: string; range: Range | null };
	let past = $state<Step[]>([]);
	let future = $state<Step[]>([]);

	const picked = $derived(range ? itemsOf(text).find((i) => range && i.at >= range.start && i.at < Math.max(range.end, range.start + 1)) : undefined);
	const tempo = $derived(tempoOf(text));
	// a bar longer or shorter than the meter is mostly a wrong note length; the import does not save such notes
	const bars = $derived(barsSummary(barProblems(text)));
	const dirty = $derived(text !== first);

	const remember = () => { past = [...past.slice(-199), { text, range }]; future = []; };
	const show = (r: Range | null) => {
		range = r;
		if (r && showText) area?.setSelectionRange(r.start, r.end);
	};
	const apply = (edit: (abc: string, r: Range | null) => { abc: string; range: Range | null } | null, needsPick = true) => {
		if (needsPick && !range) return;
		const out = edit(text, range);
		if (!out) return;
		remember();
		text = out.abc;
		show(out.range);
	};
	const undo = () => { const t = past.at(-1); if (!t) return; future = [{ text, range }, ...future]; past = past.slice(0, -1); text = t.text; show(t.range); };
	const redo = () => { const t = future[0]; if (!t) return; past = [...past, { text, range }]; future = future.slice(1); text = t.text; show(t.range); };

	// a draft from a recording takes the place of what is written; Späť brings that back
	const draft = (abc: string) => { remember(); text = abc; range = null; fromRecording = true; };

	// R: the picked note once more after it, as it is written
	function repeat(abc: string, r: Range | null): Edited | null {
		const t = r && itemsOf(abc).find((i) => i.at >= r.start && i.at < Math.max(r.end, r.start + 1));
		if (!t) return null;
		const end = t.at + t.text.length + (abc[t.at + t.text.length] === '-' ? 1 : 0);
		return { abc: abc.slice(0, end) + ' ' + t.text + abc.slice(end), range: { start: end + 1, end: end + 1 + t.text.length } };
	}

	// the buttons, each with the key MuseScore has for it
	const pitch = (key: string) => (typing
		? apply((a, r) => insertAfter(a, r, key, durationText(a, DURATIONS[value])), false)
		: apply((a, r) => letterNote(a, r!, key)));
	const length = (k: keyof typeof DURATIONS) => { value = k; if (!typing) apply((a, r) => setLength(a, r!, DURATIONS[k])); };
	const rest = () => (typing ? apply((a, r) => insertAfter(a, r, 'z', durationText(a, DURATIONS[value])), false) : apply((a, r) => restNote(a, r!)));
	const LETTERS = [['C', 'c'], ['D', 'd'], ['E', 'e'], ['F', 'f'], ['G', 'g'], ['A', 'a'], ['H', 'b']] as const;
	const LENGTHS = [['1', '1/64'], ['2', '1/32'], ['3', 'šestnástinová'], ['4', 'osminová'], ['5', 'štvrťová'], ['6', 'polová'], ['7', 'celá']] as const;
	const MOVES = [
		['o poltón vyššie', '↑', () => apply((a, r) => shiftNote(a, r!, 1))],
		['o poltón nižšie', '↓', () => apply((a, r) => shiftNote(a, r!, -1))],
		['o oktávu vyššie', 'Ctrl ↑', () => apply((a, r) => shiftNote(a, r!, 12))],
		['o oktávu nižšie', 'Ctrl ↓', () => apply((a, r) => shiftNote(a, r!, -12))]
	] as const;

	const onkeydown = (e: KeyboardEvent) => {
		const ctrl = e.ctrlKey || e.metaKey;
		if (ctrl && e.key.toLowerCase() === 's') {
			e.preventDefault();
			// a tempo typed and not left yet is saved too
			if (tempoBox && document.activeElement === tempoBox) commitTempo(tempoBox);
			flushSync();
			form.requestSubmit();
			return;
		}
		// typing in the ABC text, the tempo or anywhere else is left alone
		if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]') || e.altKey) return;
		const k = e.key;
		const run = (f: () => void) => { e.preventDefault(); f(); };
		if (ctrl) {
			if (k.toLowerCase() === 'z' && !e.shiftKey) run(undo);
			else if (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && e.shiftKey)) run(redo);
			else if (k === 'ArrowUp') run(MOVES[2][2]);
			else if (k === 'ArrowDown') run(MOVES[3][2]);
			else if (k === 'Delete' || k === 'Backspace') run(() => apply((a, r) => removeItem(a, r!)));
			return;
		}
		if (k === 'ArrowLeft') run(() => show(neighbour(text, range, -1)));
		else if (k === 'ArrowRight') run(() => show(neighbour(text, range, 1)));
		else if (k === 'ArrowUp' && picked) run(MOVES[0][2]);
		else if (k === 'ArrowDown' && picked) run(MOVES[1][2]);
		else if (k === 'Escape') run(() => { if (typing) typing = false; else range = null; });
		else if (/^[a-g]$/i.test(k) && !e.shiftKey) run(() => pitch(k.toLowerCase()));
		else if (k in DURATIONS) run(() => length(k as keyof typeof DURATIONS));
		else if (k === '0') run(rest);
		// Delete turns the picked note into a rest in note input too, as in MuseScore
		else if (k === 'Delete' || k === 'Backspace') run(() => apply((a, r) => restNote(a, r!)));
		else if (k === '.') run(() => apply((a, r) => dotLength(a, r!)));
		else if (k.toLowerCase() === 'q') run(() => apply((a, r) => scaleLength(a, r!, 0.5)));
		else if (k.toLowerCase() === 'w') run(() => apply((a, r) => scaleLength(a, r!, 2)));
		else if (k.toLowerCase() === 'r') run(() => apply(repeat));
		else if (k.toLowerCase() === 'n') run(() => (typing = !typing));
	};
	let tempoBox = $state<HTMLInputElement>();
	const commitTempo = (box: HTMLInputElement) => {
		// an empty field takes the tempo away; a number is kept within what a metronome has
		const raw = box.value.trim();
		const n = Math.min(300, Math.max(20, Math.round(Number(raw))));
		const out = setTempo(text, raw && Number.isFinite(Number(raw)) ? n : null);
		if (out !== text) {
			remember();
			// Q: is above K:, before every note, so the picked note moves by what the line grew or shrank
			const by = out.length - text.length;
			text = out;
			if (range) range = { start: range.start + by, end: range.end + by };
		}
		box.value = String(tempoOf(text) ?? '');
	};
</script>

<!-- in the capture phase, so the keys 1 to 4 do not also switch the mode (ModeTab skips a prevented key) -->
<svelte:window onkeydowncapture={onkeydown} onbeforeunload={(e) => { if (dirty && !saving) e.preventDefault(); }} />

<FromRecording {id} {title} {video} empty={!start} ondraft={draft} />

<div class="ned" class:with-text={showText}>
	<div class="opts">
		<label class="f"><span>Tempo</span>
			<span class="tempo"><input type="number" min="20" max="300" step="1" inputmode="numeric" value={tempo ?? ''} bind:this={tempoBox} onchange={(e) => commitTempo(e.currentTarget)} aria-describedby="tempo-word" />
				<span class="when" id="tempo-word">{tempo ? `úderov za minútu, ${tempoBand(tempo).label}` : 'bez tempa'}</span></span>
		</label>

		<div class="f"><span id="typing-name">Písanie nôt <kbd>N</kbd></span>
			<button type="button" class="btn sm" aria-pressed={typing} aria-labelledby="typing-name" onclick={() => (typing = !typing)}>{typing ? 'Zapnuté' : 'Vypnuté'}</button>
			<p class="help">{typing ? 'Písmeno pridá notu za vybranú, 0 pomlčku, 1 až 7 zvolí dĺžku ďalších nôt.' : 'Písmeno zmení výšku vybranej noty, 1 až 7 jej dĺžku.'}</p>
		</div>

		<div class="f"><span>Zápis ABC</span>
			<button type="button" class="btn sm" aria-pressed={showText} onclick={() => (showText = !showText)}>{showText ? 'Skryť zápis' : 'Ukázať zápis'}</button>
			<p class="help">Len pre toho, kto chce noty písať ako text. Klávesy fungujú, keď nepíšeš do textu.</p>
		</div>
	</div>

	{#if showText}
		<div class="write">
			<div class="f"><span>Zápis</span>
				<textarea bind:this={area} bind:value={text} onfocus={remember} onclick={() => (range = noteAt(text, area?.selectionStart ?? 0))}
					spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Zápis ABC"></textarea>
			</div>
			<p class="help">ABC: noty písmenami (C je stredné c, c o oktávu vyššie), dĺžka číslom v osminách, akordy v úvodzovkách, | je takt.</p>
		</div>
	{/if}

	<section class="look" aria-label="Noty">
		<div class="pad" role="toolbar" aria-label="Úpravy noty">
			<div class="grp" role="group" aria-label="Výber">
				<button type="button" class="btn sm" onclick={() => show(neighbour(text, range, -1))}>predošlá <kbd>←</kbd></button>
				<button type="button" class="btn sm" onclick={() => show(neighbour(text, range, 1))}>ďalšia <kbd>→</kbd></button>
			</div>
			<div class="grp" role="group" aria-label="Výška">
				{#each LETTERS as [name, key] (key)}
					<button type="button" class="btn sm" onclick={() => pitch(key)} disabled={!typing && !picked} title="Kláves {key.toUpperCase()}">{name} <kbd>{key.toUpperCase()}</kbd></button>
				{/each}
				{#each MOVES as [word, keys, run] (keys)}
					<button type="button" class="btn sm" onclick={run} disabled={!picked || picked.rest}>{word} <kbd>{keys}</kbd></button>
				{/each}
			</div>
			<div class="grp" role="group" aria-label="Dĺžka">
				{#each LENGTHS as [key, word] (key)}
					<button type="button" class="btn sm" aria-pressed={typing ? value === key : undefined} onclick={() => length(key)} disabled={!typing && !picked}>{word} <kbd>{key}</kbd></button>
				{/each}
				<button type="button" class="btn sm" onclick={() => apply((a, r) => dotLength(a, r!))} disabled={!picked}>bodka <kbd>.</kbd></button>
				<button type="button" class="btn sm" onclick={() => apply((a, r) => scaleLength(a, r!, 0.5))} disabled={!picked}>polovičná <kbd>Q</kbd></button>
				<button type="button" class="btn sm" onclick={() => apply((a, r) => scaleLength(a, r!, 2))} disabled={!picked}>dvojnásobná <kbd>W</kbd></button>
			</div>
			<div class="grp" role="group" aria-label="Noty">
				<button type="button" class="btn sm" onclick={rest} disabled={!typing && !picked}>pomlčka <kbd>0</kbd></button>
				<button type="button" class="btn sm" onclick={() => apply(repeat)} disabled={!picked}>zopakovať <kbd>R</kbd></button>
				<button type="button" class="btn sm" onclick={() => apply((a, r) => removeItem(a, r!))} disabled={!picked}>odstrániť <kbd>Ctrl Del</kbd></button>
				<button type="button" class="btn sm" onclick={undo} disabled={!past.length}>späť <kbd>Ctrl Z</kbd></button>
				<button type="button" class="btn sm" onclick={redo} disabled={!future.length}>znova <kbd>Ctrl Y</kbd></button>
			</div>
		</div>
		<p class="when now" aria-live="polite">
			{#if typing}Písanie nôt: nová nota príde {picked ? 'za vybranú' : 'na koniec'}, {LENGTHS.find(([k]) => k === value)?.[1]}.
			{:else if picked}{picked.rest ? 'Vybraná pomlčka' : 'Vybraná nota'}. Esc výber zruší.
			{:else}Klikni na notu v osnove alebo stlač →.{/if}
		</p>
		{#if bars}<p class="err bars" role="status">Nesedia takty: {bars}.</p>{/if}
		<Staff abc={text} label="Noty, kliknutím vyberieš notu" onpick={(r) => show(r)} selected={range} />
	</section>
</div>

<form method="POST" action="?/ulozit" class="act" bind:this={form} use:enhance={() => { saving = true; return async ({ update }) => { await update({ reset: false }); saving = false; }; }}>
	<input type="hidden" name="abc" value={text} />
	{#if fromRecording}<input type="hidden" name="zdroj" value="nahravka" />{/if}
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	<button class="btn pri" disabled={saving}>{saving ? 'Ukladám…' : 'Uložiť'} <kbd>Ctrl S</kbd></button>
	<a class="btn" href="/notes/song/{id}">Zrušiť</a>
	{#if saved}<button class="btn" formaction="?/zmazat" formnovalidate
		onclick={(e) => { if (!confirm('Zmazať noty tejto piesne? Vrátiť sa to nedá.')) e.preventDefault(); }}>Zmazať noty</button>{/if}
</form>

<style>
	.ned { display: grid; grid-template-columns: 260px minmax(0, 1fr); border: 1px solid var(--linka); background: var(--papier); }
	.ned.with-text { grid-template-columns: 260px minmax(0, 0.8fr) minmax(0, 1.25fr); }
	.ned > * { padding: 18px 20px; border-left: 1px solid var(--linka); min-width: 0; }
	.ned > .opts { border-left: 0; background: var(--stol); display: flex; flex-direction: column; gap: 18px; }
	.opts .f { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
	.tempo { display: flex; align-items: center; gap: 8px; }
	.tempo input { width: 84px; min-height: 40px; }
	.help { font-size: 13.5px; color: var(--sivy); line-height: 1.4; margin: 0; }
	.ned .write textarea { font: 400 14px/1.6 var(--mono); white-space: pre; min-height: 460px; resize: vertical; tab-size: 4; overflow-x: auto; }
	.pad { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
	.grp { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
	.pad .btn { gap: 6px; }
	.pad kbd { padding: 2px 5px; font-size: 11.5px; }
	.pad .btn[aria-pressed='true'] { background: var(--toner); color: var(--papier); }
	.now { min-height: 22px; margin: 0 0 8px; }
	.bars { margin: 0 0 8px; }
	.act { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
	.act .err { flex-basis: 100%; }
	@media (max-width: 1100px) {
		.ned, .ned.with-text { grid-template-columns: minmax(0, 1fr); }
		.ned > * { border-left: 0; border-top: 1px solid var(--linka); }
		.ned > .opts { border-top: 0; flex-direction: row; flex-wrap: wrap; }
	}
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<!-- avoid-ai-design-ignore-file: CP3 — the arrows are MuseScore's keys ← → ↑ ↓, not a flourish -->
