import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeContent, lyricsOf } from '../src/lyrics.js';

test('odd spaces become plain spaces one for one, so chord columns stay', () => {
  const raw = 'G       C\r\nNa každý deň máš';
  const out = normalizeContent(raw);
  assert.equal(out, 'G       C\nNa každý deň máš');
  assert.equal(out.split('\n')[1].length, raw.split('\r\n')[1].length);
});

test('lyrics drop chord lines and inline chords but keep the refrain mark', () => {
  assert.equal(lyricsOf('G   C\nTichá noc\n\n®: {Am}svätá noc'), 'Tichá noc\n\n®: svätá noc');
});

test('a line that is only the refrain mark stays in the words', () => {
  assert.equal(lyricsOf('®:\nD     A\nKam že to idem\n:/'), '®:\nKam že to idem\n:/');
});
