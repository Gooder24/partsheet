<!-- avoid-ai-design-ignore: K7 — :focus-visible is global in lib/ds/app.css -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { LEVEL_FARBY, POCUVANI_DENNE, XP } from '#lib/zoznam.ts';
	import type { pas as pasZ } from '#lib/server/zoznam.ts';

	let { pas, celkom, chyba }: { pas: ReturnType<typeof pasZ>; celkom: { spolu: number; vSpevniku: number; hotove: number }; chyba: string | null } = $props();
	let zaco = $state(false);
	const cislo = new Intl.NumberFormat('sk-SK');
	const percent = $derived(celkom.spolu ? (100 * celkom.hotove) / celkom.spolu : 0);
	const ja = $derived(pas.ja);
	const uLevelu = $derived(ja ? (100 * (ja.xp - ja.od)) / (ja.po - ja.od) : 0);
</script>

<section class="pas" aria-label="Ako sme na tom">
	<div class="tri">
		<div>
			<p><b>{percent.toLocaleString('sk-SK', { maximumFractionDigits: percent < 10 ? 1 : 0 })} % hotových</b> {cislo.format(celkom.hotove)} z {cislo.format(celkom.spolu)}&#32;<span class="dlhe">piesní je v spevníku a skontrolovaných</span></p>
			<span class="prog" aria-hidden="true"><i style="width:{percent}%"></i></span>
		</div>
		<div>
			<p><b>Týždenný cieľ</b> {pas.tyzden.krokov >= pas.tyzden.ciel ? 'splnený, ' : ''}{pas.tyzden.krokov} z {pas.tyzden.ciel}&#32;<span class="dlhe">spoločných krokov</span></p>
			<span class="prog" aria-hidden="true"><i style="width:{Math.min(100, (100 * pas.tyzden.krokov) / pas.tyzden.ciel)}%"></i></span>
		</div>
		{#if ja}
			<div>
				<p><b>Level {ja.level}</b> {cislo.format(ja.xp)} XP, <span class="dlhe">do levelu {ja.level + 1}</span> chýba {cislo.format(ja.po - ja.xp)} XP</p>
				<span class="prog" aria-hidden="true"><i style="width:{uLevelu}%"></i></span>
			</div>
		{/if}
	</div>
	{#if ja}
		<form method="POST" use:enhance class="dalej">
			<button class="btn" formaction="?/dalsia"><span class="dlhe">Ďalšia pieseň na overenie</span><span class="kratke">Overovať</span> <b>+{XP.overenie.body} XP</b></button>
			<button class="btn" formaction="?/nahodna"><span class="dlhe">Vypočuť náhodnú neoverenú</span><span class="kratke">Počúvať</span> {#if ja.dnesPocuvani < POCUVANI_DENNE}<b>+{XP.pocuvanie.body} XP</b>{/if}</button>
			<button type="button" class="lnk zaco" aria-expanded={zaco} onclick={() => (zaco = !zaco)}>Za čo sú XP</button>
		</form>
		{#if chyba}<p class="err" role="alert">{chyba}</p>{/if}
		{#if pas.rebricek.length}
			<div class="tyzden">
				<h2>Tento týždeň</h2>
				<ol>{#each pas.rebricek as c, i}<li><span class="num">{i + 1}.</span> <span class="nick" style={c.farba ? `--nick:${c.farba}` : ''}>{c.meno}</span> <span class="num">{c.xp} XP</span></li>{/each}</ol>
			</div>
		{/if}
		{#if zaco}<div class="za">
			<ul>
				<li>Overíš pieseň s nahrávkou: <b>+{XP.overenie.body}</b></li>
				<li>Pridáš pieseň zo zoznamu do spevníka: <b>+{XP.zaradenie.body}</b></li>
				<li>Doplníš chýbajúci odkaz alebo vyriešiš sporný typ: <b>+{XP.odkaz.body}</b></li>
				<li>Vypočuješ nahrávku a povieš, či sedí: <b>+{XP.pocuvanie.body}</b>, najviac {POCUVANI_DENNE} denne</li>
			</ul>
			<p>Za jednu vec sú XP raz. Od levelu {LEVEL_FARBY} má prezývka vlastnú farbu.</p>
		</div>{/if}
	{:else}
		<p class="host"><a class="lnk" href="/prihlasenie?spat=/zoznam">Prihlás sa</a> a môžeš si piesne brať, overovať a zbierať za to XP.</p>
	{/if}
</section>

<style>
	.pas { background: var(--papier); border: 1px solid var(--linka); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 14px; }
	.tri { display: flex; flex-wrap: wrap; gap: 14px 28px; }
	.tri > div { flex: 1 1 210px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
	p { font-size: 14.5px; line-height: 1.4; color: var(--sivy); }
	.tri b { word-spacing: .06em; display: block; font: 800 20px/1.1 var(--display); color: var(--toner); margin-bottom: 2px; }
	.dalej { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.zaco { font-size: 14.5px; padding: 6px; }
	.kratke { display: none; }
	.tyzden { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; font-size: 15px; }
	.tyzden h2 { font: 800 17px/1.2 var(--display); }
	ol { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 16px; }
	ol .num { color: var(--sivy); }
	.za { font-size: 14.5px; line-height: 1.5; }
	.za ul { padding-left: 20px; margin-bottom: 6px; }
	@media (max-width: 900px) {
		.pas { padding: 14px; gap: 12px; }
		.tri { flex-direction: column; gap: 10px; }
		.tri > div { flex: none; gap: 5px; }
		.tri p { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; white-space: nowrap; }
		.tri b { font-size: 18px; margin: 0; margin-right: auto; }
		.dlhe { display: none; }
		.kratke { display: inline; }
		.dalej .btn { flex: 1 1 0; justify-content: center; height: 46px; }
		.zaco { padding: 10px 0; }
	}
</style>
