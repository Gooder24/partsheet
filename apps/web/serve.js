import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Runs the built app: `node serve.js` instead of `node build`, same env (PORT, HOST, PARTSHEET_DB).
// With PARTSHEET_SITES="port:entry:db,..." it hosts multiple Partsheet builds in one Node process so they share the V8
// runtime and binary pages; each build still runs its own HTTP server, SvelteKit app, and SQLite database.
// Only the hashed files under /_app/immutable/ may be kept by a proxy. Everything else changes with a build, and
// Cloudflare would otherwise keep service-worker.js for hours, so phones ran the old app against the new server.
// Failed requests go to the journal (journalctl --user -u partsheet-demo): a phone's 404 is otherwise invisible here.
// A recording or photos for the import are bigger than adapter-node's 512 kB; the recordings service takes 50 MB.
process.env.BODY_SIZE_LIMIT ??= '55M';
// the compiled code is kept in the temporary directory, so the next start is about a tenth faster
enableCompileCache();

function attach(server, tag) {
	server.prependListener('request', (req, res) => {
		if (!req.url?.startsWith('/_app/immutable/')) res.setHeader('cache-control', 'no-cache');
		res.on('finish', () => {
			if (res.statusCode < 400) return;
			const h = req.headers;
			console.log(`${tag}${res.statusCode} ${req.method} ${req.url} sw=${h['service-worker'] ?? '-'} ref=${h.referer ?? '-'} ua=${h['user-agent'] ?? '-'}`);
		});
	});
}

const multi = process.env.PARTSHEET_SITES?.trim();
if (!multi) {
	const { server } = await import('./build/index.js');
	attach(server, '');
} else {
	const specs = multi.split(',').map((s) => s.trim()).filter(Boolean).map((spec) => {
		const m = /^(\d+):([^:]+):(.+)$/.exec(spec);
		if (!m) throw new Error(`invalid PARTSHEET_SITES entry: ${spec}`);
		const portNum = Number(m[1]);
		if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) throw new Error(`invalid port in PARTSHEET_SITES: ${m[1]}`);
		const port = String(portNum);
		const entry = fs.realpathSync(path.resolve(m[2]));
		const buildDir = path.dirname(entry) + path.sep;
		const resolvedDb = path.resolve(m[3]);
		const db = fs.existsSync(resolvedDb)
			? fs.realpathSync(resolvedDb)
			: path.join(fs.realpathSync(path.dirname(resolvedDb)), path.basename(resolvedDb));
		const dbDir = path.dirname(db);
		const dbStat = fs.existsSync(db) ? fs.statSync(db) : null;
		const dbId = dbStat ? `${dbStat.dev}:${dbStat.ino}` : db;
		return { port, entry, buildDir, dbDir, db, dbId };
	});
	// Reject duplicate ports, shared data dirs (session-secret & JSON sidecars live beside the DB), same DB file, or overlapping builds.
	const seenPorts = new Set();
	const seenDbDirs = new Set();
	const seenDbIds = new Set();
	for (let i = 0; i < specs.length; i++) {
		const a = specs[i];
		if (seenPorts.has(a.port)) throw new Error(`duplicate port in PARTSHEET_SITES: ${a.port}`);
		seenPorts.add(a.port);
		if (seenDbDirs.has(a.dbDir)) throw new Error(`duplicate data directory in PARTSHEET_SITES: ${a.dbDir}`);
		seenDbDirs.add(a.dbDir);
		if (seenDbIds.has(a.dbId)) throw new Error(`duplicate database file in PARTSHEET_SITES: ${a.db}`);
		seenDbIds.add(a.dbId);
		for (let j = i + 1; j < specs.length; j++) {
			const b = specs[j];
			if (a.buildDir.startsWith(b.buildDir) || b.buildDir.startsWith(a.buildDir)) {
				throw new Error(`overlapping build directories in PARTSHEET_SITES: ${a.buildDir} and ${b.buildDir}`);
			}
		}
	}
	// Register all canonical build-dir -> DB mappings before importing any build; clear PARTSHEET_DB so db.ts can never fall back.
	delete process.env.PARTSHEET_DB;
	globalThis.__partsheetDbByDir = specs.map(({ buildDir, db }) => [pathToFileURL(buildDir).href, db]);
	for (const { port, entry } of specs) {
		process.env.PORT = port;
		const { server } = await import(pathToFileURL(entry).href);
		attach(server, `[${port}] `);
	}
	delete process.env.PORT;
}
