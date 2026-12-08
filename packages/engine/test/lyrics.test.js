import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeContent, lyricsOf, isRoleLine } from '../src/lyrics.js';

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

test('a name with a colon starting a part says who sings it; refrain marks and lyrics are not names', () => {
  assert.equal(isRoleLine('Krímeš:', ''), true);
  assert.equal(isRoleLine('Druhý hlas:', undefined), true);
  assert.equal(isRoleLine('Druhý hlas:', 'štyri vajcia. :/'), false);
  assert.equal(isRoleLine('®:', ''), false);
  assert.equal(isRoleLine('/:', ''), false);
  assert.equal(isRoleLine('1. Chcem od ženy len jedno, nech dobre varí,', ''), false);
  assert.equal(isRoleLine('Tak čo toto je? Čo toto je?', ''), false);
  assert.equal(isRoleLine('Načež muž v saku pokračoval:', ''), false);
  assert.equal(isRoleLine('1:', ''), true);
  assert.equal(isRoleLine('12:', ''), true);
  assert.equal(isRoleLine('2:', 'aj zjazdovku vlastnú.'), false);
  assert.equal(isRoleLine('1. Je to už dávno', ''), false);
  assert.equal(isRoleLine('1 – Laslo', ''), false);
  assert.equal(isRoleLine('123:', ''), false);
  // a name stays in the words for Texty and search
  assert.equal(lyricsOf('Krímeš:\n/: Chcem na obed :/'), 'Krímeš:\n/: Chcem na obed :/');
});
