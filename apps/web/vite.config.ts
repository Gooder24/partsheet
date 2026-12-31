import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import Icons from 'unplugin-icons/vite';
import type { Plugin } from 'vite';
import type { Adapter } from '@sveltejs/kit';
import fs from 'node:fs';
import path from 'node:path';

// The pages a phone opens without a signal. Their code is kept in the phone; the editors, Premietanie and the rest need the
// server anyway, so their code comes when someone opens them (src/service-worker).
const WITHOUT_SIGNAL = /\/routes\/(\[mode=song\]\/(song\/\[id=id\]\/)?|manager\/(\[id=id\]\/(tlac\/)?)?|nastavenia\/|platno\/(kde\/|akordy\/|\[kod\]\/(hudobnik\/)?)?|obal\/.*)?\+(page|layout|error)\.(svelte|ts)$/;

/** Gives the service worker `virtual:bez-signalu`, the files those pages are made of: the client is built before it. */
function withoutSignal(): Plugin {
	const id = 'virtual:bez-signalu', files = new Set<string>();
	return {
		name: 'bez-signalu',
		sharedDuringBuild: true,
		resolveId: (x) => (x === id ? `\0${id}` : undefined),
		load: (x) => (x === `\0${id}` ? `export default ${JSON.stringify([...files])}` : undefined),
		// last: Vite takes away the script of a file that is only styles
		generateBundle: { order: 'post', handler(_, bundle) {
			if (this.environment.name !== 'client') return;
			const add = (name: string) => {
				const f = bundle[name];
				if (!f || files.has(name)) return;
				files.add(name);
				if (f.type !== 'chunk') return;
				f.viteMetadata?.importedCss.forEach(add);
				f.imports.forEach(add);
			};
			// SvelteKit names a node after its number, the page is what it imports
			const isNode = (f?: { facadeModuleId?: string | null }) => /\/nodes\/\d+\.js$/.test(f?.facadeModuleId ?? '');
			for (const f of Object.values(bundle)) {
				if (f.type !== 'chunk') continue;
				if (isNode(f)) {
					if (this.getModuleInfo(f.facadeModuleId!)?.importedIds.every((p) => !/\/routes\//.test(p) || WITHOUT_SIGNAL.test(p))) add(f.fileName);
				} else if (f.isEntry) {
					// the start of the app, and the part of it that it asks for by itself
					add(f.fileName);
					for (const d of f.dynamicImports) if (bundle[d]?.type === 'chunk' && !isNode(bundle[d])) add(d);
				}
			}
		} }
	};
}

/** Handles `/platno/<kod>/ws` upgrades during `vite dev` without touching Vite's HMR WebSocket. */
function platnoWsDev(): Plugin {
	return {
		name: 'platno-ws-dev',
		configureServer(server) {
			server.httpServer?.on('upgrade', (req, socket, head) => {
				if (!/^\/platno\/[^/]+\/ws(?:\?|$)/.test(req.url ?? '')) return;
				void server.ssrLoadModule('/src/lib/server/premietanieWs.ts').then(
					(mod) => mod.upgradePlatno(req, socket, head),
					() => socket.destroy()
				);
			});
		}
	};
}

/** adapter-node without what the server never opens: the maps of its own code, a second copy of the browser's files, and
 *  the gzip copies (every browser that keeps the app takes brotli; the rest get the file as it is). */
function smallAdapter(out: string): Adapter {
	const node = adapter({ out });
	return {
		...node,
		async adapt(builder) {
			await node.adapt(builder);
			for (const d of ['_app', '.vite']) fs.rmSync(path.join(out, 'server', d), { recursive: true, force: true });
			for (const f of fs.readdirSync(out, { recursive: true, encoding: 'utf8' })) {
				if (f.startsWith('server') ? f.endsWith('.js.map') : f.endsWith('.gz')) fs.rmSync(path.join(out, f));
			}
			// and the server's list of them: with it a browser that takes only gzip would ask for a file that is gone
			const table = path.join(out, 'adapter-node.js'), text = fs.readFileSync(table, 'utf8'), small = text.replace(/,\\"gz\\":\d+/g, '');
			if (small === text) throw new Error('adapter-node.js no longer names the gzip copies the way smallAdapter (vite.config.ts) takes them out');
			fs.writeFileSync(table, small);
			// attach this build's WebSocket upgrade handler to its own http.Server (also when serve.js loads multiple builds)
			const entry = path.join(out, 'index.js'), entryText = fs.readFileSync(entry, 'utf8');
			if (!entryText.includes('./server/adapter-index.js')) {
				throw new Error('build/index.js no longer re-exports ./server/adapter-index.js');
			}
			fs.writeFileSync(entry, [
				"import { server, host, path, port } from './server/adapter-index.js';",
				'const upgrade = globalThis.__partsheetUpgrade;',
				'if (upgrade) { delete globalThis.__partsheetUpgrade; server.on(\'upgrade\', upgrade); }',
				// an upgraded socket is not the http server's any more, which would wait for it and never stop
				'const closeWs = globalThis.__partsheetWsClose;',
				'if (closeWs) { delete globalThis.__partsheetWsClose; for (const s of [\'SIGTERM\', \'SIGINT\']) process.on(s, closeWs); }',
				'export { server, host, path, port };',
				''
			].join('\n'));
		}
	};
}

export default defineConfig({
	// the tests cover plain modules: without SvelteKit each test file starts in a fraction of the time
	plugins: process.env.VITEST ? [] : [
		platnoWsDev(),
		withoutSignal(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// BUILD_OUT=build-next builds a trial next to the running build/, which serve.js keeps serving
			adapter: smallAdapter(process.env.BUILD_OUT ?? 'build'),
			// adapter-node 6 no longer reads ORIGIN at runtime; without it every request looks like https
			// relative: false, because the phone keeps one empty page and answers every address with it
			paths: { origin: process.env.ORIGIN, relative: false },
			// the styles come inside the page: on a weak signal a file of their own is another round trip before the first letter
			inlineStyleThreshold: 100_000
		}),
		// one icon set (IconOven), only the icons a page imports end up in it
		Icons({ compiler: 'svelte' })
	],
	// a small font stays a file: inside the styles every page would bring all of them, needed or not
	build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
	// A phone pays for every file, also for one it keeps: what most pages share is one file, and so is the way from a
	// library to a song The editors stay apart.
	environments: { client: { build: { rolldownOptions: { output: { codeSplitting: { groups: [
		{ name: 'cesta', test: /\[mode=song\]\/(song\/\[id=id\]\/)?\+page\.svelte|components\/(SongRow|SongNav|NotesView|AutoScroll|Difficulty|Tag|Icon)|lib\/(rows|fit|swipe|wakeLock|songList|key|wide|listParts|notes\/(parts|tempo))\.|partsheet\/packages\/engine|~icons/, priority: 2 },
		{ name: 'spolocne', minShareCount: 4, priority: 1 }
	] } } } } } },
	// the build runs with nothing installed beside it
	ssr: { noExternal: ['@partsheet/engine'] },
	server: { fs: { allow: ['../../packages'] } },
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
