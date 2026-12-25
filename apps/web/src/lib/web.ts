// Which site this build is. Partsheet has the songs of the choir; VITE_WEB=general builds general.dvoriste.xyz, the same
// app for all other songs: no catalogue of Christian songs, no Masses. Each site has its own data beside its database.
const general = import.meta.env?.VITE_WEB === 'general';

export const SITE = general
	? { nazov: 'General', manifest: '/general.webmanifest', duchovne: false }
	: { nazov: 'Partsheet', manifest: '/manifest.webmanifest', duchovne: true };
