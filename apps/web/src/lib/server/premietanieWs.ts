// Minimal RFC 6455 WebSocket server for plátno live moves, built directly on node:crypto and node:http/node:net
// (no external dependency, no permessage-deflate, tiny memory footprint for multi-site hosting).
//
// Wire protocol on /platno/<id>/ws?ako=<role>[&prog=<n>][&od=<deviceId>]:
// - Server -> Client:
//     * Text frame: full JSON Stav (on connect, on program/look/outputs changes, or when a move cannot fit 1 byte).
//     * Binary frame (1 byte): encoded move for the client's confirmed `prog` (0..253 place, 254 blank on, 255 blank off).
// - Client -> Server:
//     * Text frame: "<prog>" or "<prog>:<od>" confirming the program version held by the client (once per prog change).
//     * Text frame "?": is the link alive; the server answers with the same.
//     * Binary frame (1 byte): move request (rejected on read-only `hra` addresses, ignored when `prog` is stale or `od` mismatched).
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Socket } from 'node:net';
import type { Stav } from '#lib/premietanie.ts';
import { applyByte, lenCita, screenProg, screenStav, subscribe } from './premietanie.ts';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const WS_PATH = /^\/platno\/([^/]+)\/ws$/;
const WS_KEY = /^[A-Za-z0-9+/]{22}==$/;
const DEVICE_ID = /^[\w-]{8,60}$/;
const PROG_ACK = /^(\d{1,10})(?::([\w-]{8,60}))?$/;

const MAX_PAYLOAD = 256;
const MAX_BUFFER = 1024;
const MAX_WRITE_BACKLOG = 64 * 1024;
const MAX_CONNS = 1000;

// Cloudflare Tunnel drops idle connections after ~100 s; a 2-byte ping at 55 s keeps it open with minimal traffic.
const SWEEP_MS = 15_000;
const IDLE_PING_MS = 55_000;
const RX_PING_MS = 120_000;
const PONG_TIMEOUT_MS = 20_000;

const utf8 = new TextDecoder('utf-8', { fatal: true });
const PING_FRAME = Buffer.from([0x89, 0x00]);

type Conn = {
	socket: Duplex;
	prog: number;
	od: string | undefined;
	lastWire: number;
	lastRx: number;
	pingSentAt: number;
	close: (code?: number) => void;
	destroy: () => void;
};

const conns = new Set<Conn>();
let sweepTimer: ReturnType<typeof setInterval> | undefined;

function startSweep() {
	if (sweepTimer) return;
	sweepTimer = setInterval(() => {
		const now = Date.now();
		for (const c of conns) {
			if (c.pingSentAt) {
				if (now - c.pingSentAt >= PONG_TIMEOUT_MS) c.destroy();
			} else if (now - c.lastWire >= IDLE_PING_MS || now - c.lastRx >= RX_PING_MS) {
				c.pingSentAt = now;
				c.lastWire = now;
				writeRaw(c, PING_FRAME);
			}
		}
		if (!conns.size && sweepTimer) {
			clearInterval(sweepTimer);
			sweepTimer = undefined;
		}
	}, SWEEP_MS);
	sweepTimer.unref?.();
}

function writeRaw(c: Conn, frame: Buffer) {
	if (c.socket.destroyed || !c.socket.writable) return c.destroy();
	if (c.socket.writableLength > MAX_WRITE_BACKLOG) return c.destroy();
	try {
		c.socket.write(frame);
	} catch {
		c.destroy();
	}
}

/** Encodes a single unmasked RFC 6455 server->client frame (FIN=1, RSV=0, MASK=0). */
export function encodeWsFrame(opcode: number, payload: Uint8Array): Buffer {
	const len = payload.length;
	let headLen = 2;
	if (len >= 126 && len <= 65535) headLen = 4;
	else if (len > 65535) headLen = 10;
	const out = Buffer.allocUnsafe(headLen + len);
	out[0] = 0x80 | (opcode & 0x0f);
	if (len < 126) {
		out[1] = len;
	} else if (len <= 65535) {
		out[1] = 126;
		out.writeUInt16BE(len, 2);
	} else {
		out[1] = 127;
		out.writeBigUInt64BE(BigInt(len), 2);
	}
	out.set(payload, headLen);
	return out;
}

function encodeCloseFrame(code?: number): Buffer {
	if (code === undefined) return Buffer.from([0x88, 0x00]);
	const payload = Buffer.allocUnsafe(2);
	payload.writeUInt16BE(code, 0);
	return encodeWsFrame(0x08, payload);
}

/** Checks that the HTTP Upgrade Origin header matches the request's Host (and HTTPS behind a proxy). */
export function validOrigin(req: IncomingMessage): boolean {
	const origin = req.headers.origin;
	const host = req.headers.host;
	if (typeof origin !== 'string' || !origin || typeof host !== 'string' || !host) return false;
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
	if (parsed.host.toLowerCase() !== host.toLowerCase()) return false;
	const proto = req.headers['x-forwarded-proto'];
	if (proto === 'https' && parsed.protocol !== 'https:') return false;
	return true;
}

/** Sends the last words and closes only once they left, at the latest in two seconds. */
function dopovedz(socket: Duplex, last: Buffer | string) {
	const t = setTimeout(() => socket.destroy(), 2000);
	t.unref();
	socket.end(last, () => { clearTimeout(t); socket.destroy(); });
}

function rejectUpgrade(socket: Duplex, status: number, text: string) {
	try {
		if (socket.writable && !socket.destroyed) {
			return dopovedz(socket, `HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
		}
	} catch {
		// ignore write errors on already-closed sockets
	}
	socket.destroy();
}

/** Returns true when the upgrade request targets a plátno WebSocket endpoint. */
export function isPlatnoWsUrl(url: string | undefined): boolean {
	if (!url) return false;
	try {
		return WS_PATH.test(new URL(url, 'http://localhost').pathname);
	} catch {
		return false;
	}
}

/** Handles an HTTP Upgrade request for `/platno/<id>/ws`. Never throws into the host server. */
export function upgradePlatno(req: IncomingMessage, socket: Duplex, head: Buffer): void {
	try {
		socket.on('error', () => {
			if (!socket.destroyed) socket.destroy();
		});

		if (req.method !== 'GET') return rejectUpgrade(socket, 405, 'Method Not Allowed');

		let url: URL;
		try {
			url = new URL(req.url ?? '', 'http://localhost');
		} catch {
			return rejectUpgrade(socket, 400, 'Bad Request');
		}
		const match = WS_PATH.exec(url.pathname);
		if (!match) return rejectUpgrade(socket, 404, 'Not Found');

		if (!validOrigin(req)) return rejectUpgrade(socket, 403, 'Forbidden');

		const upgrade = String(req.headers.upgrade ?? '').toLowerCase();
		const connection = String(req.headers.connection ?? '');
		const hasUpgrade = connection.split(',').some((t) => t.trim().toLowerCase() === 'upgrade');
		const version = req.headers['sec-websocket-version'];
		const key = req.headers['sec-websocket-key'];
		if (upgrade !== 'websocket' || !hasUpgrade || version !== '13' || typeof key !== 'string' || !WS_KEY.test(key)) {
			return rejectUpgrade(socket, 400, 'Bad Request');
		}

		if (conns.size >= MAX_CONNS) return rejectUpgrade(socket, 503, 'Service Unavailable');

		let id: string;
		try {
			id = decodeURIComponent(match[1]!);
		} catch {
			return rejectUpgrade(socket, 400, 'Bad Request');
		}

		const currentProg = screenProg(id);
		if (currentProg === null) return rejectUpgrade(socket, 404, 'Not Found');

		const readOnly = lenCita(id);
		const akoParam = url.searchParams.get('ako') ?? '';
		const role = readOnly || /^(ovladac|hudobnik|vystup)$/.test(akoParam) ? 'ovladac' : 'platno';
		const rawProg = url.searchParams.get('prog');
		const initProg = rawProg && /^\d{1,10}$/.test(rawProg) && Number(rawProg) === currentProg ? currentProg : -1;
		const rawOd = url.searchParams.get('od');
		const initOd = rawOd && DEVICE_ID.test(rawOd) ? rawOd : undefined;

		const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
		// Deliberately omit Sec-WebSocket-Extensions (no permessage-deflate).
		socket.write(
			'HTTP/1.1 101 Switching Protocols\r\n'
			+ 'Upgrade: websocket\r\n'
			+ 'Connection: Upgrade\r\n'
			+ `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
		);
		(socket as Socket).setNoDelay?.(true);

		let unsub: (() => void) | null = null;
		let done = false;
		const now = Date.now();
		const conn: Conn = {
			socket,
			prog: initProg,
			od: initOd,
			lastWire: now,
			lastRx: now,
			pingSentAt: 0,
			close(code?: number) {
				if (done) return;
				done = true;
				cleanup();
				try {
					if (socket.writable && !socket.destroyed) return dopovedz(socket, encodeCloseFrame(code));
				} catch {
					// ignore
				}
				socket.destroy();
			},
			destroy() {
				if (done) return;
				done = true;
				cleanup();
				if (!socket.destroyed) socket.destroy();
			}
		};

		function cleanup() {
			conns.delete(conn);
			const off = unsub;
			unsub = null;
			off?.();
			if (!conns.size && sweepTimer) {
				clearInterval(sweepTimer);
				sweepTimer = undefined;
			}
		}

		const sendText = (text: string) => {
			if (done) return;
			conn.lastWire = Date.now();
			writeRaw(conn, encodeWsFrame(0x01, Buffer.from(text, 'utf8')));
		};
		const sendByte = (byte: number) => {
			if (done) return;
			conn.lastWire = Date.now();
			writeRaw(conn, Buffer.from([0x82, 0x01, byte & 0xff]));
		};
		const sendStav = (s: Stav) => sendText(JSON.stringify(s));

		conns.add(conn);
		startSweep();

		unsub = subscribe(id, role, (s: Stav, byte?: number) => {
			if (byte !== undefined && conn.prog === s.prog) sendByte(byte);
			else sendStav(s);
		});
		if (!unsub) {
			conn.close(4004);
			return;
		}

		let buf: Buffer = Buffer.alloc(0);
		let fragOpcode = 0;
		let fragChunks: Buffer[] = [];
		let fragLen = 0;

		const handleBinary = (data: Buffer) => {
			if (readOnly) return conn.close(1008);
			if (data.length !== 1) return conn.close(1003);
			const res = applyByte(id, data[0]!, conn.prog, conn.od);
			if (!res) return conn.close(4004);
			if (!res.ok) sendStav(res.stav);
		};

		const handleText = (data: Buffer) => {
			let text: string;
			try {
				text = utf8.decode(data);
			} catch {
				return conn.close(1007);
			}
			// a page that heard nothing for a while asks whether the link still lives
			if (text === '?') return sendText('?');
			const m = PROG_ACK.exec(text);
			if (!m) return;
			const p = Number(m[1]);
			if (m[2] !== undefined) conn.od = m[2];
			const actual = screenProg(id);
			if (actual === null) return conn.close(4004);
			if (p === actual) {
				conn.prog = p;
			} else {
				conn.prog = -1;
				const stav = screenStav(id);
				if (stav) sendStav(stav);
			}
		};

		const onChunk = (chunk: Buffer) => {
			if (done || !chunk.length) return;
			try {
				if (buf.length + chunk.length > MAX_BUFFER) return conn.close(1009);
				buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;

				while (!done && buf.length >= 2) {
					const b0 = buf[0]!;
					const b1 = buf[1]!;
					const fin = (b0 & 0x80) !== 0;
					const rsv = b0 & 0x70;
					const opcode = b0 & 0x0f;
					const masked = (b1 & 0x80) !== 0;
					const len7 = b1 & 0x7f;

					if (rsv !== 0 || !masked) return conn.close(1002);

					let headerLen = 6;
					let payloadLen = len7;
					if (len7 === 126) {
						if (buf.length < 4) break;
						headerLen = 8;
						payloadLen = buf.readUInt16BE(2);
					} else if (len7 === 127) {
						return conn.close(1009);
					}

					const isControl = opcode >= 0x08;
					if (isControl) {
						if (!fin || payloadLen > 125 || (opcode !== 0x08 && opcode !== 0x09 && opcode !== 0x0a)) {
							return conn.close(1002);
						}
					} else {
						if (opcode !== 0x00 && opcode !== 0x01 && opcode !== 0x02) return conn.close(1002);
						if (payloadLen > MAX_PAYLOAD) return conn.close(1009);
						if (opcode === 0x00 && fragOpcode === 0) return conn.close(1002);
						if (opcode !== 0x00 && fragOpcode !== 0) return conn.close(1002);
					}

					if (buf.length < headerLen + payloadLen) break;

					const maskOff = headerLen - 4;
					const m0 = buf[maskOff]!, m1 = buf[maskOff + 1]!, m2 = buf[maskOff + 2]!, m3 = buf[maskOff + 3]!;
					const payload = Buffer.allocUnsafe(payloadLen);
					for (let i = 0; i < payloadLen; i++) {
						const mask = (i & 3) === 0 ? m0 : (i & 3) === 1 ? m1 : (i & 3) === 2 ? m2 : m3;
						payload[i] = buf[headerLen + i]! ^ mask;
					}
					const rest = headerLen + payloadLen;
					buf = rest === buf.length ? Buffer.alloc(0) : Buffer.from(buf.subarray(rest));

					const t = Date.now();
					conn.lastRx = t;
					conn.lastWire = t;
					conn.pingSentAt = 0;

					if (opcode === 0x09) {
						writeRaw(conn, encodeWsFrame(0x0a, payload));
					} else if (opcode === 0x0a) {
						// pong received; pingSentAt already cleared
					} else if (opcode === 0x08) {
						const closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : undefined;
						return conn.close(closeCode);
					} else if (!fin) {
						if (opcode !== 0x00) fragOpcode = opcode;
						fragLen += payload.length;
						if (fragLen > MAX_PAYLOAD) return conn.close(1009);
						fragChunks.push(payload);
					} else {
						let msgOp = opcode;
						let msg = payload;
						if (opcode === 0x00) {
							if (fragLen + payload.length > MAX_PAYLOAD) return conn.close(1009);
							fragChunks.push(payload);
							msgOp = fragOpcode;
							msg = Buffer.concat(fragChunks);
							fragOpcode = 0;
							fragChunks = [];
							fragLen = 0;
						}
						if (msgOp === 0x02) handleBinary(msg);
						else if (msgOp === 0x01) handleText(msg);
					}
				}
			} catch {
				conn.destroy();
			}
		};

		socket.on('data', onChunk);
		socket.on('end', () => conn.destroy());
		socket.on('close', () => conn.destroy());
		if (head?.length) onChunk(head);
	} catch {
		if (!socket.destroyed) socket.destroy();
	}
}

/** Closes every active WebSocket connection and stops the keepalive timer (for clean shutdown). */
export function closeAllWs(): void {
	for (const c of [...conns]) c.close(1001);
	if (sweepTimer) {
		clearInterval(sweepTimer);
		sweepTimer = undefined;
	}
}
