// Fills data/zoznam.sqlite, the catalogue at /zoznam, from its sources. It can run any time and again: states, people,
// notes, links and XP that members gave stay (they are in tables of their own, apps/web/src/lib/server/zoznamDb.ts).
//
//   node scripts/sync-zoznam.mjs --hp                 the catalogue of partsheet.dvoriste.xyz, on hp
//   node scripts/sync-zoznam.mjs --hp --parodie       the one of parodie.dvoriste.xyz
//   node scripts/sync-zoznam.mjs --piesne <songs.sqlite> [--db <zoznam.sqlite>] [--parodie]     a database here
//
// Sources (--zdroj <directory>): Partsheet takes zoznam-feed.json of the research from ~/.local/share/ultimate, or while
// it is not there playlist.json and youtube.json. The parodies come from the parody project's data/ on dell.
// --hp sends the sources to hp and runs this same script there, on the live database; the app need not restart.
// --naozaj: also when the new catalogue is much smaller than the one there.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { naplnKatalog, otvorZoznam } from '../apps/web/src/lib/server/zoznamDb.ts';
import { parodie, zFeedu, zPlaylistu } from './zoznam-zdroje.mjs';

const { values: o } = parseArgs({ options: {
  hp: { type: 'boolean' }, parodie: { type: 'boolean' }, naozaj: { type: 'boolean' }, stdin: { type: 'boolean' },
  piesne: { type: 'string' }, db: { type: 'string' }, zdroj: { type: 'string' },
} });
const koniec = (veta) => { console.error(`sync-zoznam: ${veta}`); process.exit(1); };
if (!o.hp && !o.piesne) koniec('chýba --hp alebo --piesne <databáza piesní>');

const PARODIE = { playlist: 'playlist.json', inventar: 'inventar.json', kanaly: 'kanaly.json', peterMarcin: 'peter-marcin.md', tezkejPokondr: 'tezkej-pokondr.md' };

function zdroje() {
  if (!o.parodie) {
    const dir = o.zdroj ?? path.join(os.homedir(), '.local/share/ultimate');
    const json = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const plan = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'zoznam-plan.json'), 'utf8'));
    const feed = fs.existsSync(path.join(dir, 'zoznam-feed.json'));
    console.log(`zdroj: ${feed ? 'zoznam-feed.json z researchu' : 'playlist.json a youtube.json (zoznam-feed.json ešte nie je)'}`);
    return { polozky: feed ? zFeedu(json('zoznam-feed.json'), plan) : zPlaylistu(json('playlist.json'), json('youtube.json'), plan) };
  }
  const dir = o.zdroj ?? path.join(os.homedir(), '.t3/projects/parodyproject/data');
  const citaj = fs.existsSync(dir) ? (f) => fs.readFileSync(path.join(dir, f), 'utf8')
    : (f) => execFileSync('ssh', ['dell', `cat .t3/projects/parodyproject/data/${f}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return { parodie: Object.fromEntries(Object.entries(PARODIE).map(([k, f]) => [k, f.endsWith('.json') ? JSON.parse(citaj(f)) : citaj(f)])) };
}

const vstup = o.stdin ? JSON.parse(fs.readFileSync(0, 'utf8')) : zdroje();

if (o.hp) {
  const [app, db] = o.parodie ? ['dvoriste-parodie', 'parodie.sqlite'] : ['partsheet', 'duchovne.sqlite'];
  const prikaz = `cd ${app} && ~/.local/bin/node scripts/sync-zoznam.mjs --stdin --piesne data/${db}${o.parodie ? ' --parodie' : ''}${o.naozaj ? ' --naozaj' : ''}`;
  process.exit(spawnSync('ssh', ['hp', prikaz], { input: JSON.stringify(vstup), stdio: ['pipe', 'inherit', 'inherit'] }).status ?? 1);
}

if (!fs.existsSync(o.piesne)) koniec(`databáza piesní ${o.piesne} neexistuje`);
const pdb = new DatabaseSync(o.piesne, { readOnly: true });
const piesne = pdb.prepare('SELECT id, title, artist, youtube FROM songs ORDER BY public DESC, id').all();
const polozky = vstup.polozky ?? parodie(vstup.parodie, pdb.prepare(`SELECT s.id, s.title, s.artist, s.youtube, s.dark, s.original_title, s.original_artist,
  (SELECT group_concat(t.name) FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = s.id) AS tags FROM songs s ORDER BY s.id`).all());
pdb.close();

const subor = o.db ?? path.join(path.dirname(o.piesne), 'zoznam.sqlite');
const zdb = otvorZoznam(subor);
const bolo = zdb.prepare('SELECT count(*) AS n FROM polozky WHERE aktivna = 1').get().n;
if (polozky.length < bolo * 0.8 && !o.naozaj) koniec(`nový zoznam má ${polozky.length} piesní, terajší ${bolo}. Ak je to tak správne, spusti znova s --naozaj.`);
if (bolo) {
  const zaloha = `${subor}.bak-${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' })}-pred-sync`;
  if (!fs.existsSync(zaloha)) zdb.prepare('VACUUM INTO ?').run(zaloha);
}
const r = naplnKatalog(zdb, polozky, piesne);
console.log(`${subor}: ${r.spolu} v zozname (${r.nove} nových, ${r.presunute} presunutých, ${r.skryte} skrytých), ${r.vSpevniku} spojených s ${r.piesni} piesňami spevníka (${r.sparovane} teraz)`);
zdb.close();
