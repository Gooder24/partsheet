<script lang="ts">
	// Vypočuť melódiu: a link to a video or a sound file goes to the service on asus, which takes minutes; the job waits
	// in this browser, so the page may be closed meanwhile. The draft goes into the editor, and the meter it guessed
	// from the chords can be changed while the draft is on the page.
	import { onMount } from 'svelte';
	import { METERS, melodyToAbc, type Melody, type Meter } from '#lib/notes/melody.ts';
	import Listen from '~icons/iconoven/person-listening';

	let { id, title, video, empty, ondraft }: { id: number; title: string; video: string; empty: boolean; ondraft: (abc: string) => void } = $props();

	const base = $derived(`/notes/song/${id}/noty/nahravka`);
	const KEY = $derived(`partsheet.nahravka.${id}`);
	// svelte-ignore state_referenced_locally
	let open = $state(empty);
	// svelte-ignore state_referenced_locally
	let url = $state(video);
	let files = $state<FileList>();
	let job = $state<string | null>(null);
	let sending = $state(false);
	let waiting = $state<{ label: string; part: number } | null>(null);
	let problem = $state('');
	let melody = $state.raw<Melody | null>(null);
	let meter = $state<Meter | null>(null);

	const remember = (value: string | null) => {
		job = value;
		try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch { /* it lasts until reload */ }
	};
	const write = (wanted?: Meter) => {
		const out = melody && melodyToAbc(melody, title, wanted);
		if (!out) { problem = 'V nahrávke som nepočul spev, z ktorého by boli noty.'; return; }
		meter = out.meter;
		ondraft(out.abc);
	};

	let timer: ReturnType<typeof setTimeout> | undefined;
	async function ask() {
		if (!job) return;
		const asked = job;
		const s = await fetch(`${base}?job=${asked}`).then((r) => (r.ok ? r.json() : null), () => null) as
			{ state: string; label?: string; part?: number; error?: string; melody?: Melody } | null;
		if (job !== asked) return;
		if (s?.state === 'done' && s.melody) { remember(null); waiting = null; melody = s.melody; write(); return; }
		if (s?.state === 'error') { remember(null); waiting = null; problem = s.error ?? 'Nahrávku sa nepodarilo vypočuť.'; return; }
		if (s) waiting = { label: s.label ?? '', part: s.part ?? 0 };
		timer = setTimeout(ask, 3000);
	}
	onMount(() => {
		try { job = localStorage.getItem(KEY); } catch { job = null; }
		if (job) { open = true; waiting = { label: 'Pýtam sa, ako je na tom', part: 0 }; void ask(); }
		return () => clearTimeout(timer);
	});

	async function send(e: SubmitEvent) {
		e.preventDefault();
		problem = '';
		melody = null;
		sending = true;
		const body = new FormData();
		if (files?.[0]) body.set('file', files[0]);
		else body.set('url', url);
		const r = await fetch(base, { method: 'POST', body }).then((x) => x.json(), () => null) as { id?: string; error?: string } | null;
		sending = false;
		if (!r?.id) { problem = r?.error ?? 'Nahrávku sa nepodarilo poslať, skús to znova.'; return; }
		remember(r.id);
		waiting = { label: 'Čakám v poradí', part: 0 };
		void ask();
	}
	const stop = () => { clearTimeout(timer); remember(null); waiting = null; };
</script>

<section class="rec" aria-label="Noty z nahrávky">
	{#if !open}
		<button type="button" class="btn" onclick={() => (open = true)}><Listen width="18" height="18" aria-hidden="true" />Vypočuť melódiu z videa</button>
	{:else}
		<h3><Listen width="20" height="20" aria-hidden="true" />Vypočuť melódiu z videa</h3>
		{#if waiting}
			<p class="when" role="status">{waiting.label}. Trvá to okolo 10 minút, stránku môžeš zavrieť a vrátiť sa.</p>
			<progress max="1" value={waiting.part} aria-label="Koľko je hotové"></progress>
			<button type="button" class="btn sm" onclick={stop}>Nečakať</button>
		{:else if melody}
			<p class="when" role="status">Návrh je v osnove. <b>Porovnaj ho s nahrávkou</b>, nie každá nota musí sedieť.</p>
			<div class="takt" role="group" aria-label="Takt">
				<span>Takt</span>
				{#each METERS as m (m)}<button type="button" class="btn sm" aria-pressed={meter === m} onclick={() => write(m)}>{m}</button>{/each}
			</div>
		{:else}
			<form onsubmit={send}>
				<label class="f"><span>Odkaz na YouTube</span>
					<input bind:value={url} type="url" inputmode="url" autocomplete="off" placeholder="https://www.youtube.com/watch?v=…" disabled={!!files?.length} /></label>
				<label class="f"><span>alebo zvukový súbor</span>
					<input type="file" accept="audio/*,video/mp4,video/webm" bind:files /></label>
				<button class="btn pri" disabled={sending || (!url.trim() && !files?.length)}>{sending ? 'Posielam…' : 'Vypočuť'}</button>
			</form>
			<p class="when">Napíše melódiu prvej slohy a refrénu aj s akordmi a slovami. {empty ? '' : 'Návrh nahradí noty v osnove, uložené ostanú, kým nedáš Uložiť.'}</p>
		{/if}
		{#if problem}<p class="err" role="alert">{problem}</p>{/if}
	{/if}
</section>

<style>
	.rec { margin: 0 0 14px; }
	.rec:has(h3) { border: 1px solid var(--linka); background: var(--papier); padding: 16px 20px; }
	h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; font: 700 17px var(--text); }
	form { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
	.f { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
	.f:first-child { flex: 1 1 320px; }
	form .btn { min-height: 44px; }
	.when { margin: 10px 0 0; }
	p.when:has(+ progress), p.when:has(+ .takt) { margin: 0 0 10px; }
	progress { display: block; width: 100%; height: 8px; margin: 0 0 12px; accent-color: var(--toner); }
	.takt { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
	.takt span { font-size: 14.5px; margin-right: 4px; }
	.takt .btn[aria-pressed='true'] { background: var(--toner); color: var(--papier); }
	.err { margin: 10px 0 0; }
</style>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
