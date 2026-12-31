<script lang="ts">
	import '#lib/ds/inde.css';
	import '#lib/ds/program.css';
	import Header from '#lib/components/Header.svelte';
	import SpevnikyNav from '#lib/components/SpevnikyNav.svelte';
	import TerazSaPremieta from '#lib/components/TerazSaPremieta.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import { datum, FARBY } from '#lib/program/den.ts';
	import { PRENOSNY } from '#lib/spolocenstva.ts';
	import { wholeRow } from '#lib/wholeRow.ts';
	import { TYPY } from '#lib/program/typy.ts';
	import Lock from '~icons/iconoven/lock';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { SITE } from '#lib/web.ts';

	let { data }: PageProps = $props();
	const date = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${+d}. ${+m}. ${y}`; };
	// the coming programmes at a glance, the rest on demand
	let vsetky = $state(false);
	const programy = $derived(vsetky ? data.programy : data.programy.slice(0, 8));
	const OLD = 'https://spevnik.mustangy.sk';
</script>

<svelte:head><title>Spevníky, {SITE.nazov}</title></svelte:head>

<Header mode="manager" list />
<div class="shell">
	<SpevnikyNav teraz="/manager">
		<p class="note">Rebríček, wishlist a nastavenia sú zatiaľ v <a class="lnk" href={OLD}>starom manažéri</a>. Spevník, ktorý založíš alebo zmeníš tu, sa tam neprenesie.</p>
	</SpevnikyNav>
	<main>
		<h1 class="page">Prehľad</h1>
		<TerazSaPremieta />
		{#if page.data.user}<p class="add">{#if SITE.duchovne}<a class="btn pri sm" href="/manager/novy-program">Nová omša alebo chvály</a>{/if} <a class="btn sm" href="/manager/novy">Nový spevník</a></p>{/if}
		<div class="cols">
			<section>
				{#if data.programy.length}
				<h3 class="sec">Omše a chvály <small>najbližšie hore</small></h3>
				<table class="tbl books programy" use:wholeRow>
					<thead><tr><th>Program</th><th>Deň</th><th class="wide">Čo v ňom je</th></tr></thead>
					<tbody>
						{#each programy as p (p.id)}
							<tr>
								<td class="nm"><a href="/manager/{p.id}"><i class="farba" style:--lit={FARBY[p.farba] ?? '#FFFFFF'} title={p.farba}></i><b>{p.name}</b></a>{#if !p.name.startsWith(TYPY[p.typ])}<span>{TYPY[p.typ]}</span>{/if}{#if p.kam}<span>{p.kam.miesto?.meno ?? PRENOSNY}</span>{/if}</td>
								<td class="num">{datum(p.d)}{p.cas ? ` ${p.cas}` : ''}</td>
								<td class="wide">{p.obsah}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if data.programy.length > programy.length}<p class="add"><button class="btn sm" type="button" onclick={() => (vsetky = true)}>Ukázať všetkých {data.programy.length}</button></p>{/if}
				{/if}
				<h3 class="sec">Spevníky <small>naposledy menené hore</small></h3>
				{#if data.books.length}
				<table class="tbl books" use:wholeRow>
					<thead><tr><th>Spevník</th><th class="r">Piesní</th><th class="r wide">Kapitol</th><th></th><th class="wide">Spravuje</th><th class="r wide">Zmenený</th></tr></thead>
					<tbody>
						{#each data.books as b (b.id)}
							<tr>
								<td class="nm"><a href="/manager/{b.id}"><b>{b.name}</b></a><span>{b.description.replace(/\s+/g, ' ')}</span>{#if b.kam}<span>{b.kam.spolocenstvo.meno}, {b.kam.miesto?.meno ?? PRENOSNY}</span>{/if}</td>
								<td class="num r">{b.song_count}</td>
								<td class="num r wide">{b.chapters}</td>
								<td class="v">{#if !b.public}<span title="len pre skupinu"><Lock width="17" height="17" aria-label="len pre skupinu" /></span>{/if}</td>
								<td class="wide">{#if b.owner}<span class="owner"><Avatar name={b.owner.name} size={24} /><b class="nick">{b.owner.name}</b></span>{:else}<span class="s">zmazaný účet</span>{/if}</td>
								<td class="num r wide">{date(b.modified)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{:else}
				<p class="empty">Zatiaľ tu nie je žiadny spevník.</p>
				{/if}
			</section>
			<section>
				<h3 class="sec">Posledné zmeny</h3>
				<div class="feed2">
					{#each data.days as d}
						<section>
							<h4>{d.day}</h4>
							<ul>
								{#each d.rows as r}
									<li><Avatar name={r.who.name} /><p><b class="nick">{r.who.name}</b> {r.what}{#if r.sub}<small>{r.sub}</small>{/if}</p><span class="tm num">{r.time}</span></li>
								{/each}
							</ul>
						</section>
					{:else}
					<p class="empty">Zatiaľ sa tu nič nezmenilo.</p>
					{/each}
				</div>
			</section>
		</div>
	</main>
</div>

<!-- avoid-ai-design-ignore-file: K7 — :focus-visible is global in lib/ds/app.css -->
