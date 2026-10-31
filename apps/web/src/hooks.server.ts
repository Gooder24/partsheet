import type { Handle } from '@sveltejs/kit/hooks';
import { isMode } from '#lib/modes.ts';

// the last mode you opened is where / takes you next time
export const handle: Handle = async ({ event, resolve }) => {
	const seg = event.url.pathname.split('/')[1];
	if (isMode(seg) && event.cookies.get('mode') !== seg) {
		event.cookies.set('mode', seg, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', secure: event.url.protocol === 'https:' });
	}
	return resolve(event);
};
