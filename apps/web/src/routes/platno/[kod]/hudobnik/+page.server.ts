import { redirect } from '@sveltejs/kit';
import { akordyOf, cleanCode, lenCita, screenStav, suVerejne } from '#lib/server/premietanie.ts';
import type { PageServerLoad } from './$types';

// The musicians' page of a plátno. It needs no account, as the plátno itself. Opened by the plátno's own code it can also
// move the words; the address from the QR code and from Spevníky only reads.
export const load: PageServerLoad = ({ params }) => {
	const cita = lenCita(params.kod), kod = cita ? params.kod : cleanCode(params.kod), stav = kod ? screenStav(kod) : null;
	if (!kod || !stav?.claimed) redirect(303, cita ? '/manager' : '/premietanie');
	// the chords come with the page: on a weak signal the code that would ask for them takes seconds. Not when a song is
	// private: the phone keeps this page, so then they are asked for by themselves and nothing of them stays
	return { kod, name: stav.name, cita, akordy: suVerejne(stav.queue) ? akordyOf(kod) : null, hra: stav.pos.song };
};
