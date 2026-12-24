import { enableCompileCache } from 'node:module';

// Runs the built app: `node serve.js` instead of `node build`, same env (PORT, HOST, PARTSHEET_DB).
// Only the hashed files under /_app/immutable/ may be kept by a proxy. Everything else changes with a build, and
// Cloudflare would otherwise keep service-worker.js for hours, so phones ran the old app against the new server.
// Failed requests go to the journal (journalctl --user -u partsheet-demo): a phone's 404 is otherwise invisible here.
// A recording or photos for the import are bigger than adapter-node's 512 kB; the recordings service takes 50 MB.
process.env.BODY_SIZE_LIMIT ??= '55M';
// the compiled code is kept in the temporary directory, so the next start is about a tenth faster
enableCompileCache();
const { server } = await import('./build/index.js');

server.prependListener('request', (req, res) => {
	if (!req.url?.startsWith('/_app/immutable/')) res.setHeader('cache-control', 'no-cache');
	res.on('finish', () => {
		if (res.statusCode < 400) return;
		const h = req.headers;
		console.log(`${res.statusCode} ${req.method} ${req.url} sw=${h['service-worker'] ?? '-'} ref=${h.referer ?? '-'} ua=${h['user-agent'] ?? '-'}`);
	});
});
