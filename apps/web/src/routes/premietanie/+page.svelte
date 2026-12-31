<script lang="ts">
	import '#lib/ds/inde.css';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import OznamMobil from '#lib/components/OznamMobil.svelte';
	import { invalidateAll } from '$app/navigation';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data, form }: PageProps = $props();
	const q = $derived(data.book ? `?spevnik=${data.book}` : '');
	let kam = $state<number | ''>();
	// a projector turned on meanwhile shows here by itself
	$effect(() => {
		const t = setInterval(() => { if (document.visibilityState === 'visible') void invalidateAll(); }, 10_000);
		return () => clearInterval(t);
	});
	const n = (k: number) => (k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní');
</script>

<svelte:head><title>Premietanie, {SITE.nazov}</title></svelte:head>

<Header mode="manager" />
<div class="shell">
	<SpevnikyNav teraz="/premietanie" />
	<main class="premietanie">
		<h1 class="page">Premietanie</h1>
		<p class="intro">Slová piesní na plátne alebo televízore. Obrazovku ovládaš odtiaľto, z tabletu alebo mobilu.</p>
		<p class="tu"><a class="btn" href="/platno/kde">Premietať z tohto zariadenia</a></p>

		{#if data.miesta.length}
			<h3 class="sec">Miesta</h3>
			<ul class="platna">
				{#each data.miesta as m (m.id)}
					<li>
						<form method="POST" action="?/miesto{data.book ? `&spevnik=${data.book}` : ''}"><input type="hidden" name="id" value={m.id} />
							<button>
								<b>{m.meno}</b>
								<span>{m.premietac?.piesni ? `${m.premietac.piesni} ${n(m.premietac.piesni)} v programe${m.premietac.from ? `, ${m.premietac.from}` : ''}` : 'bez programu'}</span>
								<span class="stav" class:zive={!!m.premietac?.outputs}>{m.premietac?.outputs ? 'obrazovka je zapnutá' : m.premietac?.zariadenie ? 'obrazovka je vypnutá' : 'bez premietača'}</span>
							</button>
						</form>
					</li>
				{/each}
			</ul>
			<p class="note">Zariadenie, ktoré na mieste premieta, sa vyberá na stránke miesta v <a class="lnk" href="/spolocenstva">Spoločenstvách a miestach</a>.</p>
		{/if}
		{#if data.screens.length}
			<h3 class="sec">Plátna bez miesta</h3>
			<ul class="platna">
				{#each data.screens as s (s.code)}
					<li>
						<a href="/premietanie/{s.code}{q}">
							<b>{s.name}</b>
							<span>{s.songs ? `${s.songs} ${n(s.songs)} v programe${s.from ? `, zo spevníka ${s.from}` : ''}` : 'bez programu'}</span>
							<span class="stav" class:zive={s.outputs > 0}>{s.outputs ? (s.outputs === 1 ? 'obrazovka je zapnutá' : `${s.outputs} obrazovky sú zapnuté`) : 'obrazovka je vypnutá'}</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}

		<OznamMobil />

		<h3 class="sec">Pridať plátno</h3>
		<ol class="kroky">
			<li>Na počítači pri projektore alebo televízore otvor v prehliadači <b>{data.host}/platno</b>.</li>
			<li>Obrazovka ukáže kód zo šiestich znakov. Opíš ho sem.</li>
		</ol>
		<form method="POST" action="?/pridat{data.book ? `&spevnik=${data.book}` : ''}" class="pridat">
			<label class="f kod"><span>Kód z obrazovky</span>
				<input name="kod" defaultValue={form?.kod ?? ''} required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="napr. K7M2QP" />
			</label>
			<label class="f"><span>Miesto</span>
				<select name="miesto" bind:value={kam}><option value="">bez miesta</option>{#each data.miesta as m (m.id)}<option value={m.id}>{m.meno}</option>{/each}</select>
			</label>
			{#if !kam}<label class="f"><span>Meno plátna</span>
				<input name="name" defaultValue={form?.name ?? ''} maxlength="60" placeholder="napr. Kostol, hlavné plátno" />
			</label>{/if}
			<button class="btn pri">Pridať plátno</button>
			{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
		</form>
	</main>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.premietanie{max-width:760px}
	.premietanie :global(h3.sec){margin-top:30px}
	.tu{margin-top:14px}
	.platna{list-style:none;display:flex;flex-direction:column;gap:10px}
	.platna button{width:100%;text-align:left;cursor:pointer;font:400 16px/1.4 var(--text);color:var(--toner)}
	.platna :is(a,button){display:grid;grid-template-columns:1fr auto;gap:2px 16px;background:var(--papier);border:1px solid var(--linka);border-radius:10px;padding:14px 16px;transition:border-color var(--pohyb)}
	.platna :is(a,button):hover{border-color:var(--sivy)}
	.platna b{font:800 22px/1.1 var(--display)}
	.platna span{font-size:14.5px;color:var(--sivy);grid-column:1}
	.platna .stav{grid-column:2;grid-row:1 / span 2;align-self:center;border:1.5px dashed var(--linka);border-radius:9px;padding:5px 10px;white-space:nowrap}
	.platna .stav.zive{border-style:solid;border-color:var(--toner);color:var(--toner);font-weight:700}
	.kroky{margin:0 0 16px 22px;font-size:16px;line-height:1.5;display:flex;flex-direction:column;gap:4px}
	.pridat{display:grid;grid-template-columns:180px repeat(auto-fit,minmax(170px,1fr));gap:12px;align-items:end}
	.pridat .kod input{font:800 24px/1 var(--display);letter-spacing:.12em;text-transform:uppercase}
	.pridat .kod input::placeholder{font:400 15px/1 var(--text);letter-spacing:0;text-transform:none}
	.pridat input,.pridat select,.pridat .btn{height:48px}
	.pridat .err{grid-column:1 / -1}
	@media (max-width:700px){
		.pridat{grid-template-columns:1fr}
		.platna :is(a,button){grid-template-columns:1fr}
		.platna .stav{grid-column:1;grid-row:auto;justify-self:start;margin-top:6px}
	}
</style>
