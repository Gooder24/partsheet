// What the import needs from HTML: entities decoded, an element by class, its inner HTML and its text.
import { parse, type HTMLElement } from 'node-html-parser';

export type { HTMLElement };

const MARKS: Record<string, string> = {
	acute: '́', grave: '̀', circ: '̂', uml: '̈', tilde: '̃', ring: '̊', cedil: '̧', caron: '̌'
};
const NAMED: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '­', szlig: 'ß', ndash: '–', mdash: '—',
	hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', laquo: '«', raquo: '»',
	copy: '©', reg: '®', euro: '€', bull: '•', middot: '·', times: '×', deg: '°', sharp: '♯', flat: '♭'
};

/** HTML entities in text → characters: numeric ones, the common named ones and letters with a mark (&scaron;). */
export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === '#') {
			const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
		}
		if (NAMED[e] !== undefined) return NAMED[e];
		const mark = /^([a-z])(acute|grave|circ|uml|tilde|ring|cedil|caron)$/i.exec(e);
		return mark ? (mark[1] + MARKS[mark[2]!]!).normalize('NFC') : m;
	});
}

export const parseHtml = (html: string) => parse(html, { comment: false });

/** The first element whose class list has this class, in document order. */
export const byClass = (root: HTMLElement, cls: string) => root.querySelector(`.${cls}`);

/** Text of an element with runs of space as one space, trimmed: like the old site's imp_node_text(). */
export const nodeText = (el: HTMLElement | null | undefined) => (el ? el.textContent.replace(/\s+/gu, ' ').trim() : '');

/** The page's <title>, entities decoded. */
export function titleOf(html: string): string {
	const m = /<title[^>]*>(.*?)<\/title>/is.exec(html);
	return m ? decodeEntities(m[1]!).trim() : '';
}
