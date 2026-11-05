import { error } from '@sveltejs/kit';
import { song } from '#lib/server/songs.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const s = song(params.id);
	if (!s) error(404, 'Takú pieseň nemáme.');
	return { song: s };
};
