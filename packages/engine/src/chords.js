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
const CHORD_TOKEN_REGEX = /^(\()?([A-GH])(#|b|s(?!us))?([^/\s)]*)(?:\/([A-GH])(#|b|s(?!us))?)?(\))?$/i;
const CHORD_LINE_TOKEN_REGEX = /^(\(?[A-GH](?:#|b|s(?!us))?(?:(?:maj|min|mi|m|dim|aug|sus|add)?[0-9]*(?:sus|add)?[0-9]*(?:\+|-)?)(?:\/[A-GH](?:#|b|s(?!us))?)?\)?|®:|®|:|\/:|:\/|-|x[0-9]+)$/i;

export function detectUseInternationalNotation(content) {
    return /\bBb/.test(content);
}

export function noteToSemitone(letter, accidental, useInternational) {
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

export function semitoneToNote(semitone, useInternational) {
    const names = useInternational ? CHORD_NOTE_NAMES_INTL : CHORD_NOTE_NAMES_CZ;
    return names[((semitone % 12) + 12) % 12];
}

export function transposeChordToken(token, steps, useInternational) {
    const m = token.match(CHORD_TOKEN_REGEX);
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

export function transposeChordLine(line, steps, useInternational) {
    // split while keeping the separators (spaces/commas) so alignment is preserved
    const parts = line.split(/([\s,]+)/);
    let pendingAdjust = 0; // chars to trim (>0) or add (<0) to the next separator if the previous chord changed length

    return parts.map(part => {
        const isSeparator = part.trim() === "";

        if (isSeparator) {
            if (pendingAdjust > 0 && part.length > 0) {
                const maxRemovable = Math.max(part.length - 1, 0); // always keep >= 1 char between chords
                const removed = Math.min(pendingAdjust, maxRemovable);
                part = part.slice(0, part.length - removed);
            } else if (pendingAdjust < 0) {
                part += " ".repeat(-pendingAdjust);
            }
            pendingAdjust = 0;
            return part;
        }

        if (/^(®:|®|:|\/:|:\/|-|x[0-9]+)$/i.test(part)) return part;

        const transposed = transposeChordToken(part, steps, useInternational);
        pendingAdjust = transposed.length - part.length;
        return transposed;
    }).join("");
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

export function isChordLine(line) {
    const tokens = String(line ?? "").split(/[\s,]+/).filter(Boolean);
    return tokens.length > 0 && tokens.every(token => CHORD_LINE_TOKEN_REGEX.test(token));
}
