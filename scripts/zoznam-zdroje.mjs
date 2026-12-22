// What /zoznam lists, made from its sources: rows (Polozka in apps/web/src/lib/server/zoznamDb.ts) in the order they are shown.
import { klucInterpretov, klucNazvu, ytId } from '../apps/web/src/lib/zoznam.ts';

const cisty = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

// where a song was written down before is nobody's business on the page, and how the research matched its video says
// nothing to a singer
const PRACOVNE = /^(pôvodne|zhoda názvu|najbližší kandidát|kandidát)[\s,]/i;
const poznamkaZFeedu = (n) => {
  const vety = String(n ?? '').split(/(?<=[.;])\s+(?![^„]*“)/).filter((v) => !/\bkeep\b/i.test(v) && !PRACOVNE.test(v)).join(' ').replace(/;$/, '')
    .replace(/na YouTube som nenašiel nahrávku s týmto názvom od tohto interpreta/i, 'na YouTube sa nahrávka nenašla').replace(/skladby zo Spotify pozície (?=\d)/, 'piesne #');
  return cisty(vety.charAt(0).toUpperCase() + vety.slice(1));
};

/** Partsheet, from the research: zoznam-feed.json, every row with its key. */
export function zFeedu(feed, plan) {
  return oznacPlan(feed.items.map((i) => ({
    key: i.key, pozicia: i.spotifyPos ?? null, title: i.title, artist: (i.artists ?? []).join(', '), trvanie: i.durationMs ?? null,
    spotifyId: i.spotifyId ?? null, inSpotify: !!i.inSpotify, ytId: i.ytVideoId ?? null,
    zaklad: i.suggestedStatus === 'edge' ? 'edge' : 'none', poznamka: poznamkaZFeedu(i.note),
  })), plan);
}

/** Partsheet before the research is done: the Spotify playlist and the videos found for it, with the same keys. */
export function zPlaylistu(playlist, youtube, plan) {
  const videa = new Map(youtube.report.map((r) => [`${r.spotifyId}:${r.position}`, r.video]));
  return oznacPlan(playlist.tracks.map((t, i) => ({
    key: `sp:${t.spotifyId}:${i + 1}`, pozicia: i + 1, title: t.title, artist: t.artists.join(', '), trvanie: t.durationMs ?? null,
    spotifyId: t.spotifyId, inSpotify: true, ytId: videa.get(`${t.spotifyId}:${i + 1}`) ?? null, zaklad: 'none', poznamka: null,
  })), plan);
}

function oznacPlan(polozky, plan) {
  const ids = new Set(plan.map((p) => p.spotifyId));
  return polozky.map((p) => (p.zaklad === 'none' && ids.has(p.spotifyId) ? { ...p, zaklad: 'plan' } : p));
}

// ---- parodies ----

const PROBLEMY = { 'Originál nenájdený': 'Originál sa nenašiel.', 'Neistý originál': 'Originál nie je istý.', 'Neisté video': 'Video nie je isté.' };
// the inventory names some of Uragán's songs its own way: „Krímeš - Pridaj mi“, „(Malý Mirko) Žiguli“, „Uragán / Krímeš - Európska hymna“
const bezPredpony = (t) => t.replace(/^\([^)]*\)\s*/, '').replace(/^.*(?::|\s[-–])\s+/, '').trim();
// what the lists call otherwise than the songbook
const INY_NAZOV = { 'Rocken roll? Uragán 01/2003': 'Väzenský rock', 'Fade to Grey': 'Cejchu skrejt' };
const klucPar = (artist, title) => `${klucInterpretov(artist)[0] ?? ''}|${klucNazvu(title)}`;

/** Titles of the numbered tables and of the „- **Album:** Pieseň (originál), …“ lists. Titles have commas too („Korále,
 *  sandále“), so neighbours are put together again when `pozna` knows them as one title. */
export function zTabuliek(md, pozna = () => false) {
  const cislovane = [...md.matchAll(/^\|\s*\d+\s*\|\s*([^|]+?)\s*\|/gm)].map((m) => m[1]);
  const zoznamy = [...md.matchAll(/^- \*\*[^*]+\*\*\s*((?:.|\n(?!- |\n|#))*)/gm)].flatMap((m) => {
    // brackets after a title hold the original's name, with commas of its own
    const casti = m[1].replace(/\s+/g, ' ').replace(/\([^)]*\)?/g, ',').split(',').map((t) => t.trim().replace(/^(nevydané|a) (?=\p{Lu})/u, '').replace(/\.$/, '').trim())
      .filter((t) => t && !t.startsWith('z dema '));
    const nazvy = [];
    for (let i = 0; i < casti.length; ) {
      const n = [3, 2].find((k) => i + k <= casti.length && pozna(casti.slice(i, i + k).join(', '))) ?? 1;
      nazvy.push(casti.slice(i, (i += n)).join(', '));
    }
    return nazvy;
  });
  return [...cislovane, ...zoznamy];
}

/** Dvorište: the parodies of the Spotify playlist first, in its order, then the other songs of the songbook, then what
 *  is known from the lists and not in the songbook yet. `piesne`: id, title, artist, youtube, dark, original_title,
 *  original_artist, tags (names, comma separated). */
export function parodie({ playlist, inventar, kanaly, peterMarcin, tezkejPokondr }, piesne) {
  const podla = new Map();
  for (const s of piesne) for (const a of klucInterpretov(s.artist)) { const k = `${a}|${klucNazvu(s.title)}`; if (!podla.has(k)) podla.set(k, s); }
  const idPiesne = new Map(piesne.map((s) => [s.id, s]));
  const najdi = (artists, title) => {
    for (const a of artists) for (const t of [INY_NAZOV[title] ?? title, bezPredpony(title)]) { const s = podla.get(`${klucInterpretov(a)[0]}|${klucNazvu(t)}`); if (s) return s; }
    // the inventory knows some by their id in the songbook, under the title they had in the list
    const inv = inventar.find((i) => i.dump && klucNazvu(i.title) === klucNazvu(title) && artists.some((a) => klucInterpretov(a)[0] === klucInterpretov(i.author)[0]));
    return inv ? idPiesne.get(inv.dump) : undefined;
  };
  const riadky = new Map();
  const pouzite = new Set();
  const pridaj = (title, artist, piesen, o = {}) => {
    if (piesen && pouzite.has(piesen.id)) return false;
    let key = `par:${klucPar(piesen?.artist ?? artist, piesen?.title ?? title)}`;
    if (riadky.has(key)) { if (!piesen) return false; key += `:${piesen.id}`; }
    if (piesen) pouzite.add(piesen.id);
    const original = [cisty(piesen?.original_title), cisty(piesen?.original_artist)].filter(Boolean).join(', ') || cisty(o.original);
    const problemy = (piesen?.tags ?? '').split(',').flatMap((t) => PROBLEMY[t] ?? []);
    riadky.set(key, {
      key, pozicia: o.pozicia ?? null, title: piesen?.title ?? title, artist: piesen?.artist ?? artist, trvanie: null, spotifyId: null, inSpotify: !!o.pozicia,
      ytId: ytId(piesen?.youtube) ?? o.video ?? null, zaklad: o.zaklad ?? 'none', poznamka: [original && `Originál: ${original}.`, ...problemy].filter(Boolean).join(' ') || null,
      lenClen: o.dark || !!piesen?.dark, piesen: piesen?.id ?? null,
    });
    return true;
  };
  playlist.forEach((p, i) => pridaj(p.title, p.artists.join(', '), najdi(p.artists, p.title), { pozicia: i + 1, zaklad: 'plan' }));
  for (const s of [...piesne].sort((a, b) => (a.artist ?? '').localeCompare(b.artist ?? '', 'sk') || a.title.localeCompare(b.title, 'sk'))) pridaj(s.title, s.artist ?? '', s);
  for (const i of inventar) pridaj(i.title, i.author, najdi([i.author], i.title), { original: i.original, dark: /dark/i.test(i.note ?? ''), zaklad: 'plan' });
  for (const k of kanaly) pridaj(k.title, k.author, najdi([k.author], k.title), { original: k.original, video: k.video, zaklad: 'plan' });
  for (const t of zTabuliek(peterMarcin)) pridaj(bezPredpony(t), 'Peter Marcin', najdi(['Peter Marcin'], t), { zaklad: 'plan' });
  // these were only proposed, nobody has decided to make them
  for (const t of zTabuliek(tezkejPokondr, (t) => najdi(['Těžkej Pokondr'], t))) pridaj(t, 'Těžkej Pokondr', najdi(['Těžkej Pokondr'], t));
  return [...riadky.values()];
}
