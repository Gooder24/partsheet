import { describe, expect, it } from 'vitest';
import { defaultPart, keyName, partOf } from './parts';

describe('keyName', () => {
	it('names a key the way a Slovak musician says it', () => {
		expect(keyName('Dm')).toBe('d mol');
		expect(keyName('F')).toBe('F dur');
		expect(keyName('Bb')).toBe('B dur');
		expect(keyName('A', 2)).toBe('H dur');
		expect(keyName('F#m')).toBe('fis mol');
	});
	it('moves the key for a transposing part', () => {
		// d mol sung is e mol for a clarinet in B and h mol for an alto saxophone in Es
		expect(keyName('Dm', partOf('klarinet').written)).toBe('e mol');
		expect(keyName('Dm', partOf('saxofon').written)).toBe('h mol');
		expect(keyName('F', partOf('roh').written)).toBe('C dur');
		expect(keyName('Eb', partOf('klarinet').written)).toBe('F dur');
	});
});

describe('defaultPart', () => {
	it('opens the part of the instrument from Môj part, or the voice', () => {
		expect(defaultPart(['Drums', 'Violin'])).toBe('husle');
		expect(defaultPart(['Guitar'])).toBe('gitara');
		expect(defaultPart(['Drums'])).toBe('spev');
		expect(partOf('nic').id).toBe('spev');
	});
});

describe('keyName with modes', () => {
	it('reads maj and mix as major, min as minor', () => {
		expect(keyName('Cmaj')).toBe('C dur');
		expect(keyName('Gmix')).toBe('G dur');
		expect(keyName('Amin')).toBe('a mol');
	});
});
