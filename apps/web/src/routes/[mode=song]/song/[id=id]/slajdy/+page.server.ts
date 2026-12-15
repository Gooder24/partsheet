import { error, fail, redirect } from '@sveltejs/kit';
import { song } from '#lib/server/songs.ts';
import { cleanSlides, saveSlides, savedSlides } from '#lib/server/premietanie.ts';
import { draftSlides, parseSlides, stepsOf } from '#lib/slides.ts';
import type { Actions, PageServerLoad } from './$types';

// where to go after: only a path on this site
const back = (asked: unknown, url: URL, fallback: string) => {
	const s = typeof asked === 'string' ? asked : '';
	if (!s.startsWith('/')) return fallback;
	const to = new URL(s, url.origin);
	return to.origin === url.origin ? to.pathname + to.search : fallback;
};

// The slides of a song for Premietanie. Anyone signed in fixes them: it changes what a screen shows, not the song.
export const load: PageServerLoad = ({ params, locals, url, setHeaders }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const s = song(params.id, locals.user);
	if (!s) error(404, 'Takú pieseň nemáme.');
	if (!s.public) setHeaders({ 'x-partsheet-private': '1' });
	const saved = savedSlides(s.id);
	const draft = draftSlides(s.content);
	return { id: s.id, title: s.title, artist: s.artist, text: saved?.text ?? draft, draft, saved: saved && { by: saved.by, at: saved.at },
		back: back(url.searchParams.get('spat'), url, `/${params.mode}/song/${s.id}`) };
};

export const actions: Actions = {
	// every refusal gives back the text as it was typed: the page shows the reason until that text changes
	uloz: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const typed = String(form.get('text') ?? '');
		if (!locals.user) return fail(401, { text: typed, error: 'Najprv sa prihlás.' });
		if (!song(params.id, locals.user)) return fail(404, { text: typed, error: 'Takú pieseň nemáme.' });
		const text = cleanSlides(typed);
		if (!text) return fail(400, { text: typed, error: 'Zápis je prázdny alebo priveľký.' });
		const parsed = parseSlides(text);
		if (!stepsOf(parsed).length) return fail(400, { text: typed, error: parsed.problems[0] ?? 'V zápise nie je čo premietať.' });
		saveSlides(params.id, text, locals.user.username);
		redirect(303, back(form.get('spat'), url, `/${params.mode}/song/${params.id}`));
	},
	// back to the draft made of the song's own text
	navrh: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const typed = String(form.get('text') ?? '');
		if (!locals.user) return fail(401, { text: typed, error: 'Najprv sa prihlás.' });
		if (!song(params.id, locals.user)) return fail(404, { text: typed, error: 'Takú pieseň nemáme.' });
		saveSlides(params.id, null, locals.user.username);
		const to = back(form.get('spat'), url, '');
		redirect(303, url.pathname + (to ? `?spat=${encodeURIComponent(to)}` : ''));
	}
};
