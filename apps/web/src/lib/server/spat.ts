/** Where to go after signing in, from ?spat=. Only a path on this site, so a link cannot send you elsewhere: the browser's own
 *  URL rules decide (they drop tabs and newlines, read \\ as /), and only the path goes on, percent-encoded, so nothing odd
 *  reaches the Location header. */
export function spat(url: URL, inak = '/'): string {
	const s = url.searchParams.get('spat') ?? '';
	if (!s.startsWith('/')) return inak;
	const to = new URL(s, url.origin);
	return to.origin === url.origin ? to.pathname + to.search + to.hash : inak;
}
