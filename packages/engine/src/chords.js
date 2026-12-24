// Moved from songbook_manager js/song_render.js (main), unchanged apart from ESM exports.
// Pure functions: no DOM, so the server, the browser and the migration share them.

// Central European (Czech/Slovak) chord notation uses "H" for natural B and
// "B" for A#/Bb. If a song also contains an explicit "Bb" chord, that song is
// using international notation instead, so plain "B" then means natural B.
// German/Czech sheets also sometimes flatten a root with a trailing "s"
// instead of "b" (Es = E-flat, As = A-flat, Ges = G-flat, etc.) - treated as
// an alias for "b" everywhere below (see noteToSemitone). The accidental
// alternatives below use `s(?!us)` rather than a bare `s` specifically so
// "Esus"/"Esus4" (E, quality "sus"/"sus4") isn't misread as "Es" (E-flat)
// plus a quality starting with "us" - "sus"/"susN" is far more common than
// an actual flat root immediately followed by "us", so that's the case to
// protect.
const CHORD_NOTE_NAMES_CZ = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "B", "H"];
const CHORD_NOTE_NAMES_INTL = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const CHORD_BASE_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9 };
// Share the grammar between detection and transposition: a missed chord line would
// otherwise wrap separately from its lyrics. D5# alters the fifth, not the root;
// D7/9 and A7/4 name two added notes, not a bass;
// parentheses in E(sus4), Hm7(b5) and Em(maj7)/D# belong to the quality.
const CHORD_QUALITY = String.raw`(?:maj|min|mi|m|dim|aug|sus|add)?(?:[0-9]+(?:\/[0-9]{1,2})?)?(?:(?:maj|sus|add)[0-9]*)?(?:[#b][0-9]+|[+#-]|(?<=[0-9])b)?(?:\((?:(?:maj|sus|add)[0-9]+|[#b][0-9]+)\))?`;
const CHORD_TOKEN_REGEX = new RegExp(String.raw`^(\()?([A-GH])(#|b|s(?!us))?(${CHORD_QUALITY})(?:\/([A-GH])(#|b|s(?!us))?)?(\))?$`, 'i');
const CHORD_MARKER_REGEX = /^(®:|®|:|\/:|:\/|\/|-|x[0-9]+|\(?[0-9]+x\)?)$/i;

export function detectUseInternationalNotation(content) {
    return /\bBb/.test(content);
}

function noteToSemitone(letter, accidental, useInternational) {
    letter = letter.toUpperCase();
    // "s" (Es, As, Ges...) is a German/Czech-notation flat, same as "b" - see
    // CHORD_TOKEN_REGEX's own comment.
    const isFlat = !!accidental && (accidental.toLowerCase() === "b" || accidental.toLowerCase() === "s");
    if (letter === "H") return 11;
    if (letter === "B") {
        if (isFlat) return 10;
        return useInternational ? 11 : 10;
    }
    const base = CHORD_BASE_SEMITONE[letter];
    if (base === undefined) return null;
    if (accidental === "#") return (base + 1) % 12;
    if (isFlat) return (base + 11) % 12;
    return base;
}

function semitoneToNote(semitone, useInternational) {
    const names = useInternational ? CHORD_NOTE_NAMES_INTL : CHORD_NOTE_NAMES_CZ;
    return names[((semitone % 12) + 12) % 12];
}

export function transposeChordToken(token, steps, useInternational) {
    const m = token.match(CHORD_TOKEN_REGEX);
    // "F-G", two chords on one beat: each moves
    if (!m && isChordPair(token)) return token.split("-").map(part => transposeChordToken(part, steps, useInternational)).join("-");
    if (!m) return token;
    const [, openParen, rootLetter, rootAcc, quality, bassLetter, bassAcc, closeParen] = m;

    // useInternational only affects how the ambiguous input "B" is interpreted;
    // output is always respelled in Czech/Slovak notation (B = A#/Bb, H = natural B).
    const rootSemi = noteToSemitone(rootLetter, rootAcc, useInternational);
    if (rootSemi === null) return token;

    let result = (openParen || "") + semitoneToNote(rootSemi + steps, false) + (quality || "");

    if (bassLetter) {
        const bassSemi = noteToSemitone(bassLetter, bassAcc, useInternational);
        result += "/" + (bassSemi !== null ? semitoneToNote(bassSemi + steps, false) : bassLetter + (bassAcc || ""));
    }

    return result + (closeParen || "");
}

/**
 * Length of the separator before a chord that started `want` columns after the end of the output so far: the chord
 * goes back to its column, or as close as the chord before it allows (always one space apart). Commas stay.
 */
function separatorBefore(sep, want, first) {
    const core = sep.replace(/ +$/, "");
    const trailing = sep.length - core.length;
    const min = first ? want : core.length + (trailing > 0 ? 1 : 0);
    return core + " ".repeat(Math.max(min, want) - core.length);
}

export function transposeChordLine(line, steps, useInternational) {
    // every chord keeps the column it had, so it stays over its syllable; a chord that got longer pushes the next one
    // right only as far as needed, and the one after that is back in its column where the spacing allows
    const parts = line.split(/([\s,]+)/);
    let out = "";
    let orig = 0;
    let sep = "";
    for (const part of parts) {
        if (!part) continue;
        orig += part.length;
        if (part.trim() === "" || /^[\s,]+$/.test(part)) {
            sep += part;
            continue;
        }
        out += separatorBefore(sep, orig - part.length - out.length, out === "");
        sep = "";
        out += CHORD_MARKER_REGEX.test(part) ? part : transposeChordToken(part, steps, useInternational);
    }
    return out + sep;
}

export function transposeContent(content, steps) {
    // always run (even at steps=0) so input notation gets respelled to Czech/Slovak
    const source = String(content ?? "");
    const useInternational = detectUseInternationalNotation(source);
    return source.split(/\r?\n/).map(line => {
        if (isChordLine(line)) {
            return transposeChordLine(line, steps, useInternational);
        }
        return line.replace(/\{([^}]+)\}/g, (match, inner) => "{" + transposeChordLine(inner, steps, useInternational) + "}");
    }).join("\n");
}

/** A line of only refrain or repeat marks (®:, ®, /:, :/, x2, 4x): a chord line for layout, but words for Texty. */
export function isMarkLine(line) {
    const tokens = String(line ?? "").split(/[\s,]+/).filter(Boolean);
    return tokens.length > 0 && tokens.every(token => CHORD_MARKER_REGEX.test(token));
}

const isChordPair = token => token.includes("-") && token.split("-").every(part => CHORD_TOKEN_REGEX.test(part));

const isChordOrMark = token => CHORD_TOKEN_REGEX.test(token) || CHORD_MARKER_REGEX.test(token) || isChordPair(token);

export function isChordLine(line) {
    const text = String(line ?? "");
    // most lines are words, and the first of them says so already
    const first = /[^\s,]+/.exec(text);
    if (!first || !isChordOrMark(first[0])) return false;
    return text.split(/[\s,]+/).filter(Boolean).every(isChordOrMark);
}
