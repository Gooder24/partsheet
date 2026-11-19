import type { LayoutServerLoad } from './$types';

// who is signed in, for the header; null for everyone else
export const load: LayoutServerLoad = ({ locals }) => ({ user: locals.user && { name: locals.user.name } });
