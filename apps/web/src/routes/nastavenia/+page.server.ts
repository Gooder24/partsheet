import { FIRST, isMode } from '#lib/modes.ts';
import { parseHide } from '#lib/listParts.ts';
import { previewSong } from '#lib/server/songs.ts';
import type { PageServerLoad } from './$types';

// od: the mode you came from, so the tab and the example card keep its colour
export const load: PageServerLoad = ({ cookies, url }) => {
	const od = url.searchParams.get('od') ?? cookies.get('mode');
	return { hide: parseHide(cookies.get('hide')), preview: previewSong(), mode: isMode(od ?? undefined) ? od : FIRST };
};
