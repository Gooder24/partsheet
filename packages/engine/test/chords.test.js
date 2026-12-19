// Moved from songbook_manager tests/song_render.test.js (the chord part).
import test from 'node:test';
import assert from 'node:assert/strict';
import { isChordLine, transposeChordLine, transposeChordToken, transposeContent } from '../src/chords.js';

test('recognizes Czech/Slovak chord lines and rejects lyrics', () => {
    assert.equal(isChordLine('C  G/H  Am7  F#'), true);
    assert.equal(isChordLine('(C/G) D7sus4 Aadd9 x2'), true);
    assert.equal(isChordLine('Em  A  4x'), true);
    assert.equal(isChordLine('Am G (2x)'), true);
    assert.equal(transposeContent('Em  A  4x', 2), 'F#m H  4x');
    assert.equal(isChordLine('C#m5b  G (C)'), true);
    assert.equal(transposeContent('C#m5b', 1), 'Dm5b');
    assert.equal(transposeContent('C  D  /  G', 2), 'D  E  /  A');
    assert.equal(isChordLine('Hello world'), false);
    assert.equal(isChordLine(''), false);
});

test('recognizes German/Czech "s" flat suffix (Es, As...) without misreading "sus" chords', () => {
    assert.equal(isChordLine('Esdim  Asm  Es'), true);
    // "sus"/"susN" must still parse as a quality, not "s" (flat) + "us...".
    assert.equal(isChordLine('Esus4  Csus2'), true);
});

test('transposes the "s" flat suffix (Es = E-flat) correctly, distinct from "sus" chords', () => {
    assert.equal(transposeChordToken('Esdim', 0, false), 'D#dim');
    assert.equal(transposeChordToken('Esdim', 2, false), 'Fdim');
    assert.equal(transposeChordToken('As', 0, false), 'G#');
    // Esus4 is E (natural) + "sus4", not "Es" (E-flat) + "us4".
    assert.equal(transposeChordToken('Esus4', 0, false), 'Esus4');
    assert.equal(transposeChordToken('Esus4', 2, false), 'F#sus4');
});

test('transposes Czech/Slovak notes, flats, slash chords and inline chords', () => {
    assert.equal(transposeChordToken('H7', 1, false), 'C7');
    assert.equal(transposeChordToken('B', 2, false), 'C');
    assert.equal(transposeChordToken('Bb/D', 2, true), 'C/E');
    assert.equal(transposeChordToken('(C/G)', 2, false), '(D/A)');
    assert.equal(transposeContent('C G/H\nText {Am F}', 2), 'D A/C#\nText {Hm G}');
});

test('keeps chord columns aligned when note widths change', () => {
    assert.equal(transposeContent('C  F#  G', 1), 'C# G   G#');
});

test('recognizes altered and parenthesized chords used in the live songbook', () => {
    for (const token of ['D5#', 'E(sus4)', 'D7(b5)', 'Hm(sus4)', 'Emmaj7',
        'D(add11)', 'Hm(maj7)', 'G(add2)', 'Em(b5)', 'C#m7(b5)', 'Em(maj7)/D#', 'C7maj']) {
        assert.equal(isChordLine(`D ${token} Hm Em A7`), true, token);
    }
    for (const text of ['Hello', 'Bohu', 'Amen', 'Dnes', 'Gospel', 'Cesta', 'Embrace']) {
        assert.equal(isChordLine(text), false, text);
    }
});

test('transposes roots and basses while retaining altered and parenthesized qualities', () => {
    assert.equal(transposeChordToken('D5#', 1, false), 'D#5#');
    assert.equal(transposeChordToken('E(sus4)', 1, false), 'F(sus4)');
    assert.equal(transposeChordToken('C#m7(b5)', 1, false), 'Dm7(b5)');
    assert.equal(transposeChordToken('(Em(maj7)/D#)', 2, false), '(F#m(maj7)/F)');
    assert.equal(transposeContent('D    D5#    Hm\nMalý púčik lásky', 1), 'D#   D#5#   Cm\nMalý púčik lásky');
});

test('a longer chord pushes only its neighbour; later chords stay over their syllable', () => {
    // E stays in column 21 although E(sus4) moved one column right behind D#/B
    assert.equal(transposeChordLine('D/A E(sus4)          E', 1, false), 'D#/B F(sus4)         F');
    // a shorter chord does not pull the next one left
    assert.equal(transposeChordLine('C#   D#', -1, false), 'C    D');
    // chords that touch stay one space apart and the rest of the line is unaffected
    assert.equal(transposeChordLine('A H C      D', 1, false), 'B C C#     D#');
    // commas and leading spaces are kept
    assert.equal(transposeChordLine('  A, D   E', 2, false), '  H, E   F#');
});

test("reads D7/9, A7/4 and D5+ as one chord and keeps its added notes when transposing", () => {
    assert.equal(isChordLine("D7/9   A7/4  D5+"), true);
    assert.equal(transposeChordLine("D7/9   A7/4  D5+", 2, false), "E7/9   H7/4  E5+");
});

test("reads and transposes two chords on one beat written as F-G", () => {
    assert.equal(isChordLine("  F    C  F-G"), true);
    assert.equal(isChordLine("Ej-haj, slama"), false);
    assert.equal(transposeChordToken("F-G", 2, false), "G-A");
    assert.equal(transposeChordLine("G   G7    F-G", 2, false), "A   A7    G-A");
});
