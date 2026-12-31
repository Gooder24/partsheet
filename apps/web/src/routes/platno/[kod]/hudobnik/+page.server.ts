import { redirect } from '@sveltejs/kit';
import { cleanCode, lenCita, screenStav } from '#lib/server/premietanie.ts';
import type { PageServerLoad } from './$types';

// The musicians' page of a plátno. It needs no account, as the plátno itself. Opened by the plátno's own code it can also
// move the words; the address from the QR code and from Spevníky only reads.
export const load: PageServerLoad = ({ params }) => {
	const cita = lenCita(params.kod), kod = cita ? params.kod : cleanCode(params.kod), stav = kod ? screenStav(kod) : null;
	if (!kod || !stav?.claimed) redirect(303, cita ? '/manager' : '/premietanie');
	return { kod, name: stav.name, cita };
};
