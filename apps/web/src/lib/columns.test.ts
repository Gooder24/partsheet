import { describe, expect, it } from 'vitest';
import { columns } from './columns.ts';

const stanza = (n: number) => [`${n}. prvý riadok`, 'druhý riadok', 'tretí riadok', 'štvrtý riadok'].join('\n');

describe('columns', () => {
	it('keeps a short song in one column', () => {
		expect(columns('a\nb\nc\n\nd\ne')).toEqual(['a\nb\nc\n\nd\ne', null]);
	});
	it('splits at the blank line nearest the middle, without the blank lines', () => {
		const song = [stanza(1), stanza(2), stanza(3), stanza(4)].join('\n\n');
		expect(columns(song)).toEqual([[stanza(1), stanza(2)].join('\n\n'), [stanza(3), stanza(4)].join('\n\n')]);
	});
	it('takes the chord line above a refrain with it', () => {
		const song = ['D  A', 'Raz', 'D  A', 'dva', 'D  A', 'tri', 'G   D', '®: Refrén', 'G   D', 'refrén', 'D A', 'štyri'].join('\n');
		const [left, right] = columns(song);
		expect(left.split('\n').at(-1)).toBe('tri');
		expect(right?.split('\n').slice(0, 2)).toEqual(['G   D', '®: Refrén']);
	});
	it('keeps a song with a too wide line in one column', () => {
		const song = [stanza(1), stanza(2), 'x'.repeat(60), stanza(3)].join('\n\n');
		expect(columns(song, 48)[1]).toBeNull();
		expect(columns(song)[1]).not.toBeNull();
	});
	it('stays whole when there is nowhere to split', () => {
		const song = Array.from({ length: 12 }, (_, i) => `riadok ${i}`).join('\n');
		expect(columns(song)).toEqual([song, null]);
	});
});
