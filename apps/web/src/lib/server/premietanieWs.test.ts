import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BYTE_BLANK_OFF, BYTE_BLANK_ON, encodePos, type Stav } from '#lib/premietanie.ts';
import { skusobnaDb } from './skusobna.ts';

// Two songs with multiple slides plus one long song for testing > 254 places.
const longLyrics = Array.from({ length: 30 }, (_, i) => `${i + 1}. Riadok dlhej piesne ${i + 1}`).join('\n\n');
skusobnaDb(`
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '');
	INSERT INTO songs (id, title, owner_id, public, needs_review, created, modified, content) VALUES
		(10, 'Prvá', 2, 1, 0, '', '', '1. Prvá sloha' || char(10) || char(10) || '2. Druhá sloha' || char(10) || char(10) || '3. Tretia sloha'),
		(11, 'Druhá', 2, 1, 0, '', '', '1. Jedna sloha'),
		(14, 'S akordmi', 2, 1, 0, '', '', 'C      G' || char(10) || 'Jedna sloha'),
		(13, 'Zmenená', 2, 1, 0, '', '', '1. Jedna'),
		(12, 'Dlhá', 2, 1, 0, '', '', '${longLyrics}');
`);

const { inTransaction } = await import('./db.ts');
const p = await import('./premietanie.ts');
const ws = await import('./premietanieWs.ts');
const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };

type Frame = { opcode: number; payload: Buffer };

/** Masked client->server RFC 6455 frame helper for raw wire tests. */
function clientFrame(opcode: number, payload: Buffer, opts: { masked?: boolean; rsv?: number; fin?: boolean } = {}): Buffer {
	const masked = opts.masked ?? true;
	const fin = opts.fin ?? true;
	const rsv = opts.rsv ?? 0;
	const len = payload.length;
	const lenBytes = len < 126 ? 0 : len <= 65535 ? 2 : 8;
	const maskBytes = masked ? 4 : 0;
	const out = Buffer.allocUnsafe(2 + lenBytes + maskBytes + len);
	out[0] = (fin ? 0x80 : 0) | ((rsv & 0x07) << 4) | (opcode & 0x0f);
	out[1] = (masked ? 0x80 : 0) | (len < 126 ? len : len <= 65535 ? 126 : 127);
	let off = 2;
	if (lenBytes === 2) { out.writeUInt16BE(len, off); off += 2; }
	else if (lenBytes === 8) { out.writeBigUInt64BE(BigInt(len), off); off += 8; }
	if (masked) {
		const mask = crypto.randomBytes(4);
		mask.copy(out, off);
		off += 4;
		for (let i = 0; i < len; i++) out[off + i] = payload[i]! ^ mask[i & 3]!;
	} else {
		payload.copy(out, off);
	}
	return out;
}

/** Tiny raw RFC 6455 client so tests see exact HTTP status, headers, and frame bytes on the wire. */
function openRawWs(port: number, path: string, headers: Record<string, string | undefined> = {}) {
	return new Promise<{ status: number; headers: Record<string, string>; socket: net.Socket; nextFrame: (timeoutMs?: number) => Promise<Frame>; send: (buf: Buffer) => void; closed: Promise<void> }>((resolve, reject) => {
		const key = crypto.randomBytes(16).toString('base64');
		const merged: Record<string, string | undefined> = {
			Host: `127.0.0.1:${port}`,
			Origin: `http://127.0.0.1:${port}`,
			Upgrade: 'websocket',
			Connection: 'Upgrade',
			'Sec-WebSocket-Version': '13',
			'Sec-WebSocket-Key': key,
			'Sec-WebSocket-Extensions': 'permessage-deflate; client_max_window_bits',
			...headers
		};
		const reqLines = [`GET ${path} HTTP/1.1`];
		for (const [k, v] of Object.entries(merged)) if (v !== undefined) reqLines.push(`${k}: ${v}`);
		reqLines.push('', '');

		const socket = net.connect(port, '127.0.0.1', () => socket.write(reqLines.join('\r\n')));
		socket.on('error', () => { /* handled via closed */ });

		let headDone = false;
		let raw: Buffer = Buffer.alloc(0);
		const queue: Frame[] = [];
		const waiters: ((f: Frame) => void)[] = [];
		let closeResolve!: () => void;
		const closed = new Promise<void>((r) => { closeResolve = r; });

		const parseFrames = () => {
			while (raw.length >= 2) {
				const opcode = raw[0]! & 0x0f;
				const len7 = raw[1]! & 0x7f;
				let off = 2;
				let len = len7;
				if (len7 === 126) {
					if (raw.length < 4) return;
					len = raw.readUInt16BE(2);
					off = 4;
				} else if (len7 === 127) {
					if (raw.length < 10) return;
					len = Number(raw.readBigUInt64BE(2));
					off = 10;
				}
				if (raw.length < off + len) return;
				const payload = Buffer.from(raw.subarray(off, off + len));
				raw = Buffer.from(raw.subarray(off + len));
				const frame = { opcode, payload };
				const w = waiters.shift();
				if (w) w(frame);
				else queue.push(frame);
			}
		};

		socket.on('data', (chunk: Buffer) => {
			raw = raw.length ? Buffer.concat([raw, chunk]) : chunk;
			if (!headDone) {
				const idx = raw.indexOf('\r\n\r\n');
				if (idx < 0) return;
				headDone = true;
				const headText = raw.subarray(0, idx).toString('latin1');
				raw = Buffer.from(raw.subarray(idx + 4));
				const [first, ...rest] = headText.split('\r\n');
				const status = Number(first?.split(' ')[1] ?? 0);
				const resHeaders: Record<string, string> = {};
				for (const line of rest) {
					const c = line.indexOf(':');
					if (c > 0) resHeaders[line.slice(0, c).toLowerCase()] = line.slice(c + 1).trim();
				}
				parseFrames();
				resolve({
					status,
					headers: resHeaders,
					socket,
					send: (b) => socket.write(b),
					closed,
					nextFrame: (timeoutMs = 2000) => {
						const ready = queue.shift();
						if (ready) return Promise.resolve(ready);
						return new Promise<Frame>((res, rej) => {
							const t = setTimeout(() => rej(new Error('timeout waiting for ws frame')), timeoutMs);
							waiters.push((f) => { clearTimeout(t); res(f); });
						});
					}
				});
				return;
			}
			parseFrames();
		});
		socket.on('close', () => closeResolve());
		socket.on('error', (err) => { if (!headDone) reject(err); });
	});
}

let server: http.Server;
let port = 0;

beforeAll(async () => {
	server = http.createServer();
	server.on('upgrade', ws.upgradePlatno);
	await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => {
		port = (server.address() as net.AddressInfo).port;
		res();
	}));
});

afterAll(async () => {
	ws.closeAllWs();
	await new Promise<void>((res) => server.close(() => res()));
});

describe('premietanie WebSocket transport', () => {
	it('sends 1-byte moves both ways without permessage-deflate and syncs with SSE/POST', async () => {
		const code = p.newScreen();
		expect(p.claim(code, anna, 'Kostol')).toBeNull();
		const loaded = p.apply(code, { op: 'queue', ids: [10, 11] }, anna) as Stav;
		const prog = loaded.prog;

		const sseSeen: Stav[] = [];
		const offSse = p.subscribe(code, 'ovladac', (s) => sseSeen.push(s))!;

		const ctrl = await openRawWs(port, `/platno/${code}/ws?ako=ovladac&prog=${prog}`);
		const screen = await openRawWs(port, `/platno/${code}/ws?ako=platno&prog=${prog}`);
		expect(ctrl.status).toBe(101);
		expect(ctrl.headers['sec-websocket-extensions']).toBeUndefined();
		expect(screen.status).toBe(101);

		// Initial JSON Stav on connect (screen connecting also updates outputs on ctrl)
		const cInit = await ctrl.nextFrame();
		expect(cInit.opcode).toBe(0x01);
		const sInit = await screen.nextFrame();
		expect(sInit.opcode).toBe(0x01);
		const cOutputs = await ctrl.nextFrame();
		expect(cOutputs.opcode).toBe(0x01);
		expect((JSON.parse(cOutputs.payload.toString()) as Stav).outputs).toBe(1);

		// Song 0 has 3 steps (-1..3 -> 5 slots), Song 1 has 1 step (-1..1 -> 3 slots)
		const target = encodePos([3, 1], { song: 0, step: 2 })!;
		ctrl.send(clientFrame(0x02, Buffer.from([target])));

		const cEcho = await ctrl.nextFrame();
		const sMove = await screen.nextFrame();
		expect(cEcho.opcode).toBe(0x02);
		expect(cEcho.payload.byteLength).toBe(1);
		expect(cEcho.payload[0]).toBe(target);
		expect(sMove.opcode).toBe(0x02);
		expect(sMove.payload.byteLength).toBe(1);
		expect(sMove.payload[0]).toBe(target);
		expect(p.screenStav(code)!.pos).toEqual({ song: 0, step: 2 });
		expect(sseSeen.at(-1)!.pos).toEqual({ song: 0, step: 2 });

		// Hide words (1 byte) keeps pos
		ctrl.send(clientFrame(0x02, Buffer.from([BYTE_BLANK_ON])));
		expect((await screen.nextFrame()).payload).toEqual(Buffer.from([BYTE_BLANK_ON]));
		expect((await ctrl.nextFrame()).payload).toEqual(Buffer.from([BYTE_BLANK_ON]));
		expect(p.screenStav(code)!.blank).toBe(true);
		expect(p.screenStav(code)!.pos).toEqual({ song: 0, step: 2 });

		// Show words (1 byte) keeps pos
		ctrl.send(clientFrame(0x02, Buffer.from([BYTE_BLANK_OFF])));
		expect((await screen.nextFrame()).payload).toEqual(Buffer.from([BYTE_BLANK_OFF]));
		expect((await ctrl.nextFrame()).payload).toEqual(Buffer.from([BYTE_BLANK_OFF]));
		expect(p.screenStav(code)!.blank).toBe(false);

		// HTTP POST (apply) also broadcasts 1 byte to synced WS clients
		p.apply(code, { op: 'set', pos: { song: 1, step: 0 }, blank: false }, null);
		const fromPost = await screen.nextFrame();
		expect(fromPost.opcode).toBe(0x02);
		expect(fromPost.payload).toEqual(Buffer.from([encodePos([3, 1], { song: 1, step: 0 })!]));

		offSse();
		ctrl.socket.destroy();
		screen.socket.destroy();
	});

	it('ignores stale-program bytes until the client confirms the new prog and replies with full Stav', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		const s1 = p.apply(code, { op: 'queue', ids: [10] }, anna) as Stav;

		const ctrl = await openRawWs(port, `/platno/${code}/ws?ako=ovladac&prog=${s1.prog}`);
		expect((await ctrl.nextFrame()).opcode).toBe(0x01);

		// Program changes on server -> prog increments, full Stav sent
		const s2 = p.apply(code, { op: 'queue', ids: [11, 10] }, anna) as Stav;
		expect(s2.prog).toBe(s1.prog + 1);
		const changedMsg = await ctrl.nextFrame();
		expect(changedMsg.opcode).toBe(0x01);
		expect((JSON.parse(changedMsg.payload.toString()) as Stav).prog).toBe(s2.prog);

		const revBefore = p.screenStav(code)!.rev;
		const posBefore = p.screenStav(code)!.pos;

		// Stale byte sent before confirming s2.prog -> MUST be ignored and answered with full Stav
		ctrl.send(clientFrame(0x02, Buffer.from([2])));
		const resync = await ctrl.nextFrame();
		expect(resync.opcode).toBe(0x01);
		const parsed = JSON.parse(resync.payload.toString()) as Stav;
		expect(parsed.rev).toBe(revBefore);
		expect(parsed.pos).toEqual(posBefore);

		// Confirm current prog, then 1-byte move works
		ctrl.send(clientFrame(0x01, Buffer.from(String(s2.prog))));
		const target = encodePos([1, 3], { song: 1, step: 1 })!;
		ctrl.send(clientFrame(0x02, Buffer.from([target])));
		const ack = await ctrl.nextFrame();
		expect(ack.opcode).toBe(0x02);
		expect(ack.payload).toEqual(Buffer.from([target]));
		expect(p.screenStav(code)!.pos).toEqual({ song: 1, step: 1 });

		ctrl.socket.destroy();
	});

	it('never allows a read-only hra address to move anything, while still pushing 1-byte updates to it', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		const s1 = p.apply(code, { op: 'queue', ids: [10, 11] }, anna) as Stav;
		const hra = s1.hra!;
		expect(p.lenCita(hra)).toBe(true);

		const guest = await openRawWs(port, `/platno/${hra}/ws?ako=hudobnik&prog=${s1.prog}`);
		expect(guest.status).toBe(101);
		expect((await guest.nextFrame()).opcode).toBe(0x01);

		// Guest receives 1-byte updates from legitimate moves
		const b = encodePos([3, 1], { song: 0, step: 1 })!;
		p.applyByte(code, b, s1.prog);
		const pushed = await guest.nextFrame();
		expect(pushed.opcode).toBe(0x02);
		expect(pushed.payload).toEqual(Buffer.from([b]));

		// Guest tries to move -> rejected (close 1008) and screen stays untouched
		const revBefore = p.screenStav(code)!.rev;
		guest.send(clientFrame(0x02, Buffer.from([encodePos([3, 1], { song: 1, step: 0 })!])));
		const closeFrame = await guest.nextFrame();
		expect(closeFrame.opcode).toBe(0x08);
		expect(closeFrame.payload.readUInt16BE(0)).toBe(1008);
		await guest.closed;
		expect(p.screenStav(code)!.rev).toBe(revBefore);
		expect(p.screenStav(code)!.pos).toEqual({ song: 0, step: 1 });
	});

	it('checks Origin on upgrade and survives malformed, unmasked, oversized and unauthorised messages', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		const s1 = p.apply(code, { op: 'queue', ids: [10] }, anna) as Stav;

		// Bad Origin -> 403
		const evil = await openRawWs(port, `/platno/${code}/ws`, { Origin: 'https://evil.example' });
		expect(evil.status).toBe(403);
		await evil.closed;

		// Missing Origin -> 403
		const noOrigin = await openRawWs(port, `/platno/${code}/ws`, { Origin: undefined });
		expect(noOrigin.status).toBe(403);
		await noOrigin.closed;

		// Missing screen -> 404
		const missing = await openRawWs(port, '/platno/ZZZZZZ/ws');
		expect(missing.status).toBe(404);
		await missing.closed;

		// Unmasked client frame -> protocol error 1002
		const c1 = await openRawWs(port, `/platno/${code}/ws?prog=${s1.prog}`);
		await c1.nextFrame();
		c1.send(clientFrame(0x02, Buffer.from([1]), { masked: false }));
		expect((await c1.nextFrame()).payload.readUInt16BE(0)).toBe(1002);
		await c1.closed;

		// Oversized payload (> 256 B) -> 1009
		const c2 = await openRawWs(port, `/platno/${code}/ws?prog=${s1.prog}`);
		await c2.nextFrame();
		c2.send(clientFrame(0x01, Buffer.alloc(400, 0x41)));
		expect((await c2.nextFrame()).payload.readUInt16BE(0)).toBe(1009);
		await c2.closed;

		// Wrong binary length (2 bytes) -> 1003
		const c3 = await openRawWs(port, `/platno/${code}/ws?prog=${s1.prog}`);
		await c3.nextFrame();
		c3.send(clientFrame(0x02, Buffer.from([1, 2])));
		expect((await c3.nextFrame()).payload.readUInt16BE(0)).toBe(1003);
		await c3.closed;

		// Non-UTF-8 text -> 1007; garbage text ignored; server stays healthy
		const c4 = await openRawWs(port, `/platno/${code}/ws?prog=${s1.prog}`);
		await c4.nextFrame();
		c4.send(clientFrame(0x01, Buffer.from('not-a-prog')));
		c4.send(clientFrame(0x01, Buffer.from([0xff, 0xfe])));
		expect((await c4.nextFrame()).payload.readUInt16BE(0)).toBe(1007);
		await c4.closed;

		// Another projector (`od`) took over: old projector's byte is ignored and answered with full Stav
		p.apply(code, { op: 'premietac', id: 'new_device_1234', meno: 'Notebook' }, null);
		const oldDev = await openRawWs(port, `/platno/${code}/ws?ako=platno&prog=${s1.prog}&od=old_device_1234`);
		await oldDev.nextFrame();
		const rev = p.screenStav(code)!.rev;
		oldDev.send(clientFrame(0x02, Buffer.from([1])));
		const rejected = await oldDev.nextFrame();
		expect(rejected.opcode).toBe(0x01);
		expect((JSON.parse(rejected.payload.toString()) as Stav).rev).toBe(rev);
		oldDev.socket.destroy();
	});

	it('answers a page that asks whether the link still lives, and sends the last words before it closes', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		const s1 = p.apply(code, { op: 'queue', ids: [10] }, anna) as Stav;
		const c = await openRawWs(port, `/platno/${code}/ws?ako=ovladac&prog=${s1.prog}`);
		await c.nextFrame();
		c.send(clientFrame(0x01, Buffer.from('?')));
		expect(await c.nextFrame()).toEqual({ opcode: 0x01, payload: Buffer.from('?') });
		// presses sent one after another, without waiting, are answered in the order they went
		for (const b of [1, 2, 3]) c.send(clientFrame(0x02, Buffer.from([b])));
		for (const b of [1, 2, 3]) expect((await c.nextFrame()).payload).toEqual(Buffer.from([b]));
		ws.closeAllWs();
		expect((await c.nextFrame()).payload.readUInt16BE(0)).toBe(1001);
		await c.closed;
	});

	it('has everyone load the program again when a script changed a song in the database', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		p.apply(code, { op: 'queue', ids: [13, 10] }, anna);
		const { prog, songs } = p.programOf(code)!;
		expect(songs[0]!.steps).toHaveLength(1);
		const screen = await openRawWs(port, `/platno/${code}/ws?ako=platno&prog=${prog}`);
		await screen.nextFrame();
		inTransaction((db) => db.exec("UPDATE songs SET content = '1. Jedna' || char(10) || char(10) || '2. Dve' WHERE id = 13"));
		const now = p.programOf(code)!;
		expect(now.songs[0]!.steps).toHaveLength(2);
		expect(now.prog).toBe(prog + 1);
		const told = await screen.nextFrame();
		expect((JSON.parse(told.payload.toString()) as Stav).prog).toBe(prog + 1);
		expect(p.programOf(code)!.prog).toBe(prog + 1);
		screen.socket.destroy();
	});

	it('plays a song of the program in another key without loading the program again, also after a song is added', () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		const s1 = p.apply(code, { op: 'queue', ids: [14, 10] }, anna) as Stav;
		const key = () => p.akordyOf(code)!.songs.find((x) => x.id === 14)!;
		expect(key().key).toBe('C');
		// the one who plays need not be signed in
		const s2 = p.apply(code, { op: 'ton', id: 14, o: 1 }, null) as Stav;
		p.apply(code, { op: 'ton', id: 14, o: 1 }, null);
		expect(s2).toMatchObject({ prog: s1.prog, ton: 1, pos: s1.pos });
		expect(key()).toMatchObject({ key: 'D', content: expect.stringMatching(/^D +A\nJedna sloha$/) });
		p.apply(code, { op: 'add', id: 11 }, anna);
		expect(key().key).toBe('D');
		for (let i = 0; i < 14; i++) p.apply(code, { op: 'ton', id: 14, o: -1 }, null);
		expect(key().key).toBe('C');
		expect(p.apply(code, { op: 'ton', id: 10, o: 1 }, null)).toMatch(/nemá akordy/);
		expect(p.apply(code, { op: 'ton', id: 12, o: 1 }, null)).toMatch(/nemáme/);
	});

	it('falls back to full JSON broadcast when a program has more than 254 places', async () => {
		const code = p.newScreen();
		p.claim(code, anna, 'Kostol');
		// 9 copies of song 12 (30 steps each -> 32 slots each -> 288 places > 254)
		const s1 = p.apply(code, { op: 'queue', ids: Array.from({ length: 9 }, () => 12) }, anna) as Stav;
		const screen = await openRawWs(port, `/platno/${code}/ws?ako=platno&prog=${s1.prog}`);
		await screen.nextFrame();

		// Place 254+ (song 8, step 10 -> flat index 8*32 + 11 = 267) -> full JSON frame
		p.apply(code, { op: 'set', pos: { song: 8, step: 10 }, blank: false }, null);
		const bigMove = await screen.nextFrame();
		expect(bigMove.opcode).toBe(0x01);
		expect((JSON.parse(bigMove.payload.toString()) as Stav).pos).toEqual({ song: 8, step: 10 });

		// Place < 254 (song 0, step 1 -> flat index 2) still sends 1 byte
		p.apply(code, { op: 'set', pos: { song: 0, step: 1 }, blank: false }, null);
		const smallMove = await screen.nextFrame();
		expect(smallMove.opcode).toBe(0x02);
		expect(smallMove.payload).toEqual(Buffer.from([2]));

		screen.socket.destroy();
	});
});
