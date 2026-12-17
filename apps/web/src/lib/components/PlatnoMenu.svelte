<script lang="ts">
	// The menu of the plátno itself, for whoever holds the tablet that projects: which Mass, which song, hidden words,
	// and whether the device is ready for a church without a signal. It lies over the words, so the whole congregation
	// sees it: it opens by a tap on the top edge or a long press and closes with the first choice.
	import type { Live } from '#lib/premietanie.svelte.ts';
	import { LAYOUTS, type Layout } from '#lib/premietanie.ts';

	let { live, layout, setLayout, bezSiete, close }: { live: Live; layout: Layout; setLayout: (to: Layout) => void; bezSiete: 'ano' | 'nie' | 'caka'; close: () => void } = $props();
	const stav = $derived(live.stav!);
	const knihy = $derived(live.zasoba?.knihy ?? []);
	const omse = $derived(knihy.filter((k) => k.kedy)), ostatne = $derived(knihy.filter((k) => !k.kedy));
	const kedy = $derived(live.stiahnute ? new Date(live.stiahnute).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
	const pripravene = $derived(bezSiete === 'ano' && (!!kedy || !stav.miesto));
	const ios = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
	const zPlochy = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || ('standalone' in navigator && !!navigator.standalone);
	const dotyk = matchMedia('(pointer: coarse)').matches;
	const celaVie = !!document.documentElement.requestFullscreen && !zPlochy;
	const cela = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())?.catch(() => {});
	const n = (k: number) => `${k} ${k === 1 ? 'pieseň' : k >= 2 && k <= 4 ? 'piesne' : 'piesní'}`;
	const vyber = (id: number) => { live.pick(id); };
	const pust = (fn: () => void) => { fn(); close(); };
	let okno: HTMLElement;
	$effect(() => okno.focus());
</script>

{#snippet kniha(k: (typeof knihy)[number])}
	<li><button class="pol" aria-pressed={stav.kniha === k.id} onclick={() => vyber(k.id)}><b>{k.name}</b><span>{k.kedy && !k.name.includes(k.kedy) ? `${k.kedy}, ` : ''}{n(k.ids.length)}</span></button></li>
{/snippet}

<div class="ponuka" role="dialog" aria-label="Ponuka plátna" tabindex="-1" bind:this={okno}>
	<header>
		<div>
			<h1>{stav.name}</h1>
			<p class="siet" role="status">
				{#if pripravene}<b>Pripravené aj bez internetu.</b> {live.online ? (kedy ? `Stiahnuté ${kedy}.` : '') : `Teraz je zariadenie bez spojenia${kedy ? `, piesne má z ${kedy}` : ''}.`}
				{:else if bezSiete === 'caka'}Sťahujem piesne, aby sa premietalo aj bez internetu. Nechaj stránku chvíľu otvorenú.
				{:else if !live.online}Bez spojenia so serverom.
				{:else}Tento prehliadač si stránku nenechá, bez internetu ju znova neotvorí.{/if}
			</p>
		</div>
		<button class="tl pri" onclick={close}>Premietať</button>
	</header>

	<div class="stlpce">
		{#if knihy.length}
			<section>
				{#if omse.length}<h2>Omše a chvály</h2><ul>{#each omse as k (k.id)}{@render kniha(k)}{/each}</ul>{/if}
				{#if ostatne.length}<h2>Spevníky</h2><ul>{#each ostatne as k (k.id)}{@render kniha(k)}{/each}</ul>{/if}
			</section>
		{/if}
		<section>
			<h2>{stav.from ?? 'Program'}</h2>
			{#if live.program.length}
				<ol>
					{#each live.program as p, i (`${i}-${p.id}`)}
						<li><button class="pol ps-i" aria-current={i === stav.pos.song ? 'true' : undefined} onclick={() => pust(() => live.go({ song: i, step: -1 }))}><i>{i + 1}</i><b>{p.title}</b></button></li>
					{/each}
				</ol>
			{:else}<p class="pozn">{knihy.length ? 'Vyber, čo sa bude premietať.' : 'Zatiaľ tu nie je žiadny spevník. Založ ho v Partsheete pre toto miesto.'}</p>{/if}
		</section>
		<section class="nast">
			<h2>Obrazovka</h2>
			<p class="tlacidla">
				<button class="tl" aria-pressed={stav.blank} onclick={() => pust(() => live.blank(!stav.blank))}>{stav.blank ? 'Ukázať slová' : 'Skryť slová'}</button>
				{#if celaVie}<button class="tl" onclick={() => pust(cela)}>Celá obrazovka</button>{/if}
			</p>
			<div class="rozl" role="group" aria-label="Rozloženie">
				{#each LAYOUTS as l (l.id)}<button class="tl" aria-pressed={layout === l.id} title={l.hint} onclick={() => setLayout(l.id)}>{l.label}</button>{/each}
			</div>
			<p class="pozn">{dotyk ? 'Ťuknutie vpravo ide ďalej, vľavo späť. Ponuku otvorí ťuknutie na horný okraj alebo dlhé podržanie.' : 'Šípky a klikátko posúvajú slová, B ich skryje, M alebo kliknutie otvorí túto ponuku.'}</p>
			{#if dotyk && !zPlochy}
				<p class="pozn">{#if ios}Na plochu: v Safari ťukni na Zdieľať a Pridať na plochu. Ikonu potom raz otvor ešte s internetom, aby si piesne stiahla aj ona.{:else}Na plochu: v ponuke prehliadača vyber Pridať na plochu.{/if}</p>
			{/if}
		</section>
	</div>
</div>

<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<style>
	.ponuka{position:absolute;inset:0;z-index:5;background:var(--toner);color:#fff;display:flex;flex-direction:column;gap:22px;overflow:auto;cursor:auto;
		padding:max(22px,env(safe-area-inset-top)) max(26px,env(safe-area-inset-right)) max(26px,env(safe-area-inset-bottom)) max(26px,env(safe-area-inset-left));touch-action:pan-y;outline:none}
	header{display:flex;gap:20px;align-items:flex-start}
	header > div{flex:1;min-width:0}
	h1{font:800 34px/1.05 var(--display)}
	h2{font:800 21px/1.1 var(--display);margin:0 0 10px}
	ul + h2{margin-top:22px}
	.siet,.pozn{font-size:15.5px;line-height:1.45;color:#C9CED2;margin-top:6px;max-width:62ch}
	.siet b{color:#fff}
	.stlpce{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:26px 30px;align-items:start}
	ul,ol{list-style:none;display:flex;flex-direction:column;gap:6px}
	.pol{width:100%;min-height:52px;display:flex;flex-direction:column;justify-content:center;gap:2px;text-align:left;border:1.5px solid #545C63;border-radius:10px;background:none;color:#fff;padding:8px 14px;cursor:pointer;font:400 17px/1.25 var(--text)}
	.pol span{font-size:14.5px;color:#C9CED2}
	.pol:hover,.tl:hover{border-color:#C9CED2}
	.pol[aria-pressed=true],.pol[aria-current],.tl[aria-pressed=true],.tl.pri{background:#fff;border-color:#fff;color:var(--toner)}
	.pol[aria-pressed=true] span{color:var(--sivy)}
	.ps-i{flex-direction:row;align-items:center;justify-content:flex-start;gap:12px;min-height:46px}
	.ps-i i{font:800 24px/1 var(--cisla);color:#C9CED2;min-width:24px}
	.ps-i[aria-current] i{color:var(--toner)}
	.tl{min-height:48px;border:1.5px solid #545C63;border-radius:10px;background:none;color:#fff;font:700 16px/1 var(--text);padding:0 16px;cursor:pointer}
	.tlacidla,.rozl{display:flex;flex-wrap:wrap;gap:8px}
	.rozl{margin-top:8px}
	.nast .pozn{margin-top:14px}
</style>
