import { existsSync } from 'node:fs';
import adapter from '@sveltejs/adapter-static';
import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const basePath = (process.env.BASE_PATH ?? '') as '' | `/${string}`;
const specPath = '/spec/seql.pdf';
const languageSpecUrl = existsSync(new URL(`./static${specPath}`, import.meta.url))
	? `${basePath}${specPath}`
	: '';

export default defineConfig({
	plugins: [
		svelteDevtools(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			adapter: adapter(),
			paths: { base: basePath }
		})
	],
	define: {
		'import.meta.env.LANGUAGE_SPEC_URL': JSON.stringify(languageSpecUrl)
	},
	server: { allowedHosts: true },
	devtools: { apply: 'serve', clientAuth: true }
});
