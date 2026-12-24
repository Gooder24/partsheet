import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import Icons from 'unplugin-icons/vite';

export default defineConfig({
	// the tests cover plain modules: without SvelteKit each test file starts in a fraction of the time
	plugins: process.env.VITEST ? [] : [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// BUILD_OUT=build-next builds a trial next to the running build/, which serve.js keeps serving
			adapter: adapter({ out: process.env.BUILD_OUT ?? 'build' }),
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
	server: { fs: { allow: ['../../packages'] } },
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
