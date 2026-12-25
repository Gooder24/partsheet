import { isChordLine, isMarkLine } from './chords.js';

// U+00A0 and friends came in with copy-paste from supermusic. Replacing them one for one keeps every
// chord above the text in its column (docs/DESIGN.md, data fixes).
const ODD_SPACES = /[   ]/g;

/** Normalise line endings and odd spaces, keep everything else as written. */
export function normalizeContent(content) {
  return String(content ?? '').replace(/\r\n?/g, '\n').replace(ODD_SPACES, ' ');
}

// "Krímeš:" or "Druhý hlas:" alone at the start of a part: who sings it from there on (Dvorište's duets and sketches)
// or only the singer's number ("1:"), with who is who written under the song ("1 – Laslo")
const ROLE = /^(\p{Lu}[\p{L}\p{N} .&+-]{0,29}|\d{1,2}):$/u;

/** A line naming who sings the part it starts; `prev` is the line above it, a role starts a part only after a blank line. */
export function isRoleLine(line, prev) {
  const name = String(line ?? '').trim();
  // a sentence ending in a colon ("Načež muž v saku pokračoval:") is words, a name has at most three
  return ROLE.test(name) && name.split(/\s+/).length <= 3 && !String(prev ?? '').trim();
}

/** The words only: chord lines and {inline} chords removed, ® kept as the refrain mark. For search and Texty. */
export function lyricsOf(content) {
  const lines = [];
  for (const line of normalizeContent(content).split('\n')) {
    if (isChordLine(line) && !isMarkLine(line)) continue;
    const words = line.includes('{') ? line.replace(/\{[^}]*\}/g, '') : line;
    lines.push((/\t|  /.test(words) ? words.replace(/[ \t]+/g, ' ') : words).trim());
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
