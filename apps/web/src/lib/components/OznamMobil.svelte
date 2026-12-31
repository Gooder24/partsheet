<script lang="ts">
	// „Tell this phone when I start projecting": a switch of this one browser (lib/server/oznamenia.ts).
	import { onMount } from 'svelte';
	import { toto } from '#lib/premietanie.svelte.ts';

	let stav = $state<'zistujem' | 'nevie' | 'plocha' | 'vyp' | 'zap' | 'zakazane'>('zistujem');
	let robi = $state(false);
	let sprava = $state('');
	let kluc = '';
	const api = '/premietanie/oznamenia';
	const json = (method: string, telo: object) => fetch(api, { method, body: JSON.stringify(telo), headers: { 'content-type': 'application/json' } });
	const odber = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

	onMount(async () => {
		if (!('PushManager' in window) || !navigator.serviceWorker) {
			// Safari on an iPhone has them only in a page put on the home screen
			stav = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'plocha' : 'nevie';
			return;
		}
		// asked for now, so that the tap goes right to the browser's question
		kluc = await fetch(api, { cache: 'no-store' }).then(async (r) => (await r.json()).kluc).catch(() => '');
		if (Notification.permission === 'denied') stav = 'zakazane';
		else stav = (await odber()) ? 'zap' : 'vyp';
	});
	async function zapni() {
		robi = true;
		sprava = '';
		try {
			if ((await Notification.requestPermission()) !== 'granted') return void (stav = Notification.permission === 'denied' ? 'zakazane' : 'vyp');
			const o = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: kluc });
			const res = await json('POST', { endpoint: o.endpoint, zariadenie: toto().id });
			if (!res.ok) throw new Error(String(res.status));
			stav = 'zap';
			sprava = (await res.json()).prisli ? 'Skúšobné oznámenie je na ceste.' : 'Zapnuté, skúšobné oznámenie sa však nepodarilo poslať.';
		} catch {
			sprava = 'Nepodarilo sa to zapnúť. Skontroluj internet a skús to znova.';
		} finally {
			robi = false;
		}
	}
	async function vypni() {
		robi = true;
		const o = await odber().catch(() => null);
		if (o) {
			await json('DELETE', { endpoint: o.endpoint }).catch(() => null);
			await o.unsubscribe().catch(() => false);
		}
		stav = 'vyp';
		sprava = '';
		robi = false;
	}
</script>

{#if stav !== 'zistujem' && stav !== 'nevie'}
	<h3 class="sec">Oznámenie na toto zariadenie</h3>
	{#if stav === 'plocha'}
		<p class="note">Na iPhone daj Partsheet najprv na plochu (Zdieľať, Pridať na plochu) a otvor ho odtiaľ. Potom sa tu dá zapnúť správa, keď začneš premietať.</p>
	{:else if stav === 'zakazane'}
		<p class="note">Oznámenia sú pre túto stránku v prehliadači zakázané. Povoľ ich v nastavení stránky a otvor ju znova.</p>
	{:else}
		<p class="note">Keď na notebooku začneš premietať, príde sem správa a ťuknutím otvoríš ovládač.</p>
		<p class="oz">{#if stav === 'zap'}<button class="btn" onclick={vypni} disabled={robi}>Vypnúť oznámenia</button>{:else}<button class="btn pri" onclick={zapni} disabled={robi}>Zapnúť oznámenia</button>{/if}</p>
	{/if}
	{#if sprava}<p class="note" role="status">{sprava}</p>{/if}
{/if}

<style>
	.oz{margin:12px 0}
</style>
