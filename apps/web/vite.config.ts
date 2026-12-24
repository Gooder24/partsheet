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
			paths: { origin: process.env.ORIGIN, relative: false }
		}),
		// one icon set (IconOven), only the icons a page imports end up in it
		Icons({ compiler: 'svelte' })
	],
	server: { fs: { allow: ['../../packages'] } },
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
