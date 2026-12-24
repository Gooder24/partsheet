import { managerPage } from '#lib/server/spevnik.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => managerPage();
