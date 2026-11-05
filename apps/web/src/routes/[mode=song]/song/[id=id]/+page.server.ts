import { error } from '@sveltejs/kit';
import { song, libraryOrder } from '#lib/server/songs.ts';
import { neighbours } from '#lib/songList.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const s = song(params.id);
	if (!s) error(404, 'Takú pieseň nemáme.');
	// a song opened without a list (a link, the app's history) walks the whole library
	return { song: s, around: neighbours({ q: '', songs: libraryOrder() }, s.id) };
};
