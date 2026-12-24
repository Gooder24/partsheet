// Shared by the HTTP tests: starts the server (SERVER=node: `node serve.js`; SERVER=rust: the binary) on a fresh database
// next to which the test writes its JSON files, and talks to it only over HTTP. Answers are read from __data.json (devalue),
// JSON endpoints and action answers, never from rendered HTML.
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unflatten } from 'devalue';

export const KIND = process.env.SERVER ?? 'node';
const WEB = path.resolve(import.meta.dirname, '..');
const SCHEMA = path.resolve(WEB, '../../scripts/schema.sql');
const RUST = process.env.PARTSHEET_RUST ?? path.resolve(WEB, '../server/target/release/partsheet-server');
if (KIND !== 'node' && KIND !== 'rust') throw new Error(`SERVER must be node or rust, not ${KIND}`);

/** The accounts the tests sign in as (the ids and names their fixtures give them). */
export const SIGNED = {
	sef: { id: 1, username: 'sef' }, anna: { id: 2, username: 'anna' }, boris: { id: 3, username: 'boris' }, cyril: { id: 4, username: 'cyril' },
	x: { id: 10, username: 'x' }, cudzí: { id: 11, username: 'cudzí' }
} as const;
export type Who = keyof typeof SIGNED;

/** A free port on 127.0.0.1. */
export function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const s = net.createServer().listen(0, '127.0.0.1', () => {
			const a = s.address() as net.AddressInfo;
			s.close(() => resolve(a.port));
		});
	});
}

export type App = {
	base: string;
	dir: string;
	db: string;
	/** Cookie that signs the user in (the session secret is written next to the database, as lib/server/auth.ts reads it). */
	cookie(who: Who): string;
	/** Runs SQL on the database the server reads (its own connection, closed after the call). */
	sql<T = Record<string, unknown>>(q: string, ...args: (string | number | null)[]): T[];
	/** Writes a JSON file next to the database (the notes, keys, programmes and other files the app keeps there). */
	json(name: string, data: unknown): void;
	/** Reads a JSON file next to the database; undefined when there is none. */
	readJson<T = any>(name: string): T | undefined;
	stop(): Promise<void>;
};

/** proxy: no ORIGIN, so the app takes its requests for https behind a proxy (the redirect from plain http is tested so). */
export type StartOpts = { sql?: string; env?: Record<string, string>; json?: Record<string, unknown>; proxy?: boolean };

/** The database with the real schema and `sql` in it, in a folder of its own. */
export function freshDb(sql = ''): { dir: string; db: string } {
	const dir = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'partsheet-http-'));
	const db = path.join(dir, 'partsheet.sqlite');
	const d = new DatabaseSync(db);
	d.exec(fs.readFileSync(SCHEMA, 'utf8') + sql);
	d.close();
	return { dir, db };
}

export async function startApp(opts: StartOpts = {}): Promise<App> {
	const { dir, db } = freshDb(opts.sql);
	const secret = crypto.randomBytes(32);
	fs.writeFileSync(path.join(dir, 'session-secret'), secret.toString('hex'), { mode: 0o600 });
	for (const [name, data] of Object.entries(opts.json ?? {})) fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
	const port = await freePort();
	const base = `http://127.0.0.1:${port}`;
	const env = {
		...process.env,
		PARTSHEET_DB: db,
		PORT: String(port),
		HOST: '127.0.0.1',
		// no outside service answers: a test that needs one points these at a stand-in (see stub())
		PARTSHEET_AUDIO_URL: 'http://127.0.0.1:9',
		SPEVNIK_URL: 'http://127.0.0.1:9',
		// the app's own address, as features/run.ts sets it; without it the adapter takes every request for https
		ORIGIN: opts.proxy ? '' : base,
		...opts.env
	} as Record<string, string>;
	if (opts.proxy) delete env.ORIGIN;
	const cmd = KIND === 'node' ? [process.execPath, ['serve.js']] as const : [RUST, [] as string[]] as const;
	const child: ChildProcess = spawn(cmd[0], cmd[1], { cwd: WEB, env, stdio: ['ignore', 'ignore', 'inherit'] });
	const stop = async () => {
		if (child.exitCode === null && child.signalCode === null) {
			await new Promise<void>((done) => { child.once('exit', () => done()); child.kill(); });
		}
		fs.rmSync(dir, { recursive: true, force: true });
	};
	try {
		for (let i = 0; ; i++) {
			if (child.exitCode !== null) throw new Error(`the ${KIND} server exited with ${child.exitCode}`);
			try { await fetch(base, { redirect: 'manual' }); break; } catch {
				if (i > 300) throw new Error('the server did not start');
				await new Promise((r) => setTimeout(r, 100));
			}
		}
	} catch (e) {
		await stop();
		throw e;
	}
	return {
		base,
		dir,
		db,
		cookie: (who) => {
			const payload = `${Buffer.from(SIGNED[who].username).toString('base64url')}.${Math.floor(Date.now() / 1000) + 3600}`;
			return `ps_session=${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
		},
		sql: (q, ...args) => {
			const d = new DatabaseSync(db);
			try { return d.prepare(q).all(...args).map((r) => ({ ...r })) as any[]; } finally { d.close(); }
		},
		json: (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data)),
		readJson: (name) => {
			const f = path.join(dir, name);
			return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined;
		},
		stop
	};
}

/** Sends a request to the app. `who` signs the request in; `form` is sent as a form, `json` as JSON. */
export async function send(app: App, p: string, init: { method?: string; who?: Who; headers?: Record<string, string>; form?: Record<string, string | Blob> | FormData; json?: unknown; body?: BodyInit; signal?: AbortSignal } = {}): Promise<Response> {
	const headers: Record<string, string> = { ...init.headers };
	if (init.who) headers.cookie = app.cookie(init.who);
	// a browser sends its Origin with every form post; SvelteKit turns down a post without one
	if (init.method === 'POST' || init.form || init.json !== undefined) headers.origin ??= app.base;
	let body: BodyInit | undefined = init.body;
	if (init.json !== undefined) { body = JSON.stringify(init.json); headers['content-type'] ??= 'application/json'; }
	if (init.form) {
		if (init.form instanceof FormData) body = init.form;
		else {
			const f = new FormData();
			for (const [k, v] of Object.entries(init.form)) f.set(k, v);
			body = f;
		}
	}
	return fetch(app.base + p, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body, redirect: 'manual', signal: init.signal });
}

/** Reads a page's data the way the browser does: GET <page>/__data.json, devalue inside. Undefined for a page that answers
 *  with a non-data node (a redirect or an error). */
export async function pageData(app: App, p: string, who?: Who): Promise<any> {
	const [path, query] = p.split('?');
	const res = await send(app, `${path.replace(/\/$/, '')}/__data.json${query ? `?${query}` : ''}`, { who });
	const j = await res.json() as { type: string; nodes?: { type: string; data?: string; status?: number }[]; status?: number };
	const node = j.nodes?.at(-1) as { type: string; data?: unknown[] } | undefined;
	if (node?.type === 'data' && node.data) return unflatten(node.data);
	return j;
}

export type Answer = { type: 'success' | 'failure' | 'redirect' | 'error'; status?: number; data?: any; location?: string; raw: any };

/** Posts an action the way the enhanced form does: accept JSON and the action header, so the answer is in JSON. */
export async function action(app: App, p: string, form: Record<string, string | Blob> | FormData = {}, who?: Who, name?: string): Promise<Answer> {
	const res = await send(app, name ? `${p}?/${name}` : p, { method: 'POST', who, form, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
	const raw = await res.json() as any;
	return { type: raw.type, status: raw.status ?? res.status, data: typeof raw.data === 'string' ? unflatten(JSON.parse(raw.data)) : raw.data, location: raw.location, raw };
}

/** The answer as it comes off the wire: the body is not decoded, so a compressed one stays compressed. */
export function raw(app: App, p: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
	return new Promise((resolve, reject) => {
		const u = new URL(app.base + p);
		const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host } }, (res) => {
			const chunks: Buffer[] = [];
			res.on('data', (c: Buffer) => chunks.push(c));
			res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
		});
		req.on('error', reject);
		req.end();
	});
}

/** A stand-in for another site (the old song site, the recordings service, the import's proxy): records what it got. */
export type Got = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };
export async function stub(handler: (got: Got, res: http.ServerResponse) => void): Promise<{ base: string; got: Got[]; close(): Promise<void> }> {
	const got: Got[] = [];
	const server = http.createServer((req, res) => {
		let body = '';
		req.setEncoding('utf8');
		req.on('data', (c) => { body += c; });
		req.on('end', () => {
			const g = { method: req.method ?? '', url: req.url ?? '', headers: req.headers, body };
			got.push(g);
			handler(g, res);
		});
	});
	const port = await freePort();
	await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
	return { base: `http://127.0.0.1:${port}`, got, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}
