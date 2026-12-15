import fs from 'node:fs';
import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { backgroundFile } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// The background file of a screen, in parts when the browser asks for a range (a video in a loop does).
export const GET: RequestHandler = ({ params, request }) => {
	const f = backgroundFile(params.kod, params.subor);
	if (!f) error(404, 'Také pozadie nie je.');
	const asked = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
	let start = 0;
	let end = f.size - 1;
	let status = 200;
	if (asked && (asked[1] || asked[2])) {
		if (asked[1]) {
			start = Number(asked[1]);
			if (asked[2]) end = Math.min(end, Number(asked[2]));
		} else start = Math.max(0, f.size - Number(asked[2]));
		if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${f.size}` } });
		status = 206;
	}
	const headers = new Headers({ 'content-type': f.type, 'accept-ranges': 'bytes', 'content-length': String(end - start + 1),
		// a new file has a new name, so this one never changes
		'cache-control': 'public, max-age=31536000, immutable' });
	if (status === 206) headers.set('content-range', `bytes ${start}-${end}/${f.size}`);
	return new Response(Readable.toWeb(fs.createReadStream(f.path, { start, end })) as ReadableStream<Uint8Array>, { status, headers });
};
