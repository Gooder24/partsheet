import { defineParams } from '@sveltejs/kit/params';
import { isSongMode } from '#lib/modes.ts';

export const params = defineParams({
	// lyrics, chords, notes: the modes that show songs
	song: (p) => (isSongMode(p) ? p : undefined),
	id: (p) => (/^\d+$/.test(p) ? Number(p) : undefined)
});
