// See https://svelte.dev/docs/kit/types#app.d.ts
import type { User } from '#lib/server/auth.ts';

declare global {
	namespace App {
		interface Locals {
			user: User | null;
			/** who is signed in, also where a new account is only a visitor and `user` is null (lib/server/ucty.ts) */
			ucet: User | null;
		}
	}
}

export {};
