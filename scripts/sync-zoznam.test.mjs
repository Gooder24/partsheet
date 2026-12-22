import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { parodie, zFeedu, zPlaylistu, zTabuliek } from './zoznam-zdroje.mjs';

const ID = (n) => `spotify${String(n).padStart(15, '0')}`;
const plan = JSON.parse(fs.readFileSync(new URL('./zoznam-plan.json', import.meta.url), 'utf8'));

test('the playlist and the research give the same keys, so what people did survives the change of source', () => {
  const tracks = [ID(1), ID(2), ID(1)].map((spotifyId, i) => ({ spotifyId, title: `Pieseň ${i}`, artists: ['A', 'B'], durationMs: 1000 }));
  const z1 = zPlaylistu({ tracks }, { report: [{ spotifyId: ID(1), position: 3, video: 'video000003' }] }, [{ spotifyId: ID(2) }]);
  assert.deepEqual(z1.map((p) => [p.key, p.ytId, p.zaklad]), [[`sp:${ID(1)}:1`, null, 'none'], [`sp:${ID(2)}:2`, null, 'plan'], [`sp:${ID(1)}:3`, 'video000003', 'none']]);
  const feed = { items: tracks.map((t, i) => ({ ...t, key: `sp:${t.spotifyId}:${i + 1}`, spotifyPos: i + 1, inSpotify: true })) };
  assert.deepEqual(zFeedu(feed, []).map((p) => p.key), z1.map((p) => p.key));
});

test('a disputed song of the research stays disputed also when it is in the plan, and its note is cleaned', () => {
  const [p] = zFeedu({ items: [{ key: 'k', title: 'T', artists: ['A'], spotifyId: ID(1), suggestedStatus: 'edge', note: 'Rap. Z poznámky v Keep.' }] }, [{ spotifyId: ID(1) }]);
  assert.deepEqual([p.zaklad, p.poznamka], ['edge', 'Rap.']);
  const poznamka = (note) => zFeedu({ items: [{ key: 'k', title: 'T', artists: [], note }] }, [])[0].poznamka;
  assert.equal(poznamka('rap (Empo); pôvodne bez zhody ISRC; zhoda názvu, interpreta a verzie, rovnaký album „Hlas (feat. B; C)“, rozdiel dĺžky 0.3 s'), 'Rap (Empo)');
  assert.equal(poznamka('pôvodne bez zhody ISRC; na YouTube som nenašiel nahrávku s týmto názvom od tohto interpreta'), 'Na YouTube sa nahrávka nenašla');
  assert.equal(poznamka('pôvodne odlišná dĺžka; najbližší kandidát https://youtu.be/aaaaaaaaaaa (X): rozdiel dĺžky 7 s'), null);
});

test('the plan is 16 different songs', () => assert.equal(new Set(plan.map((p) => p.spotifyId)).size, 16));

test('lists: commas in titles, brackets and what is not a title', () => {
  const md = '| 1 | Prvá | x |\n\n- **Album:** Korále, sandále (A, B), nevydané Sen (C), Ty (D) a Born kreslí (E) z dema Nič,\n  Je to. \n- **Inde:** Raz\n';
  assert.deepEqual(zTabuliek(md, (t) => t === 'Korále, sandále'), ['Prvá', 'Korále, sandále', 'Sen', 'Ty', 'Born kreslí', 'Je to', 'Raz']);
});

test('parodies: the playlist, the rest of the songbook, then what is only in the lists, every song once', () => {
  const p = (id, title, artist, o = {}) => ({ id, title, artist, youtube: null, dark: 0, original_title: null, original_artist: null, tags: null, ...o });
  const zoznam = parodie({
    playlist: [{ title: 'Druhá', artists: ['Autor'] }, { title: 'Druhá', artists: ['Autor'] }, { title: 'Nová', artists: ['Autor'] }],
    inventar: [{ title: 'Prvá', author: 'Autor' }, { title: 'Tajná', author: 'Autor', note: 'dark' }], kanaly: [], peterMarcin: '| 1 | Rocken roll? Uragán 01/2003 | x |\n', tezkejPokondr: '',
  }, [p(1, 'Prvá', 'Autor'), p(2, 'Druhá', 'Autor', { original_title: 'Second', original_artist: 'Band', tags: 'Neisté video', dark: 1 }), p(3, 'Väzenský rock', 'Peter Marcin')]);
  assert.deepEqual(zoznam.map((r) => [r.title, r.piesen, r.pozicia, r.zaklad, r.lenClen]),
    [['Druhá', 2, 1, 'plan', true], ['Nová', null, 3, 'plan', false], ['Prvá', 1, null, 'none', false], ['Väzenský rock', 3, null, 'none', false], ['Tajná', null, null, 'plan', true]]);
  assert.equal(zoznam[0].poznamka, 'Originál: Second, Band. Video nie je isté.');
});

test('the script fills a database, runs again without a change and refuses a list that shrank', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-zoznam-'));
  try {
    const songs = path.join(dir, 'songs.sqlite');
    const db = new DatabaseSync(songs);
    db.exec("CREATE TABLE songs (id INTEGER PRIMARY KEY, title TEXT, artist TEXT, youtube TEXT, public INTEGER); INSERT INTO songs VALUES (1, 'Pieseň 0', 'A', NULL, 1)");
    db.close();
    const zdroj = (n) => {
      fs.writeFileSync(path.join(dir, 'playlist.json'), JSON.stringify({ tracks: Array.from({ length: n }, (_, i) => ({ spotifyId: ID(i), title: `Pieseň ${i}`, artists: ['A'] })) }));
      fs.writeFileSync(path.join(dir, 'youtube.json'), '{"report":[]}');
    };
    const args = [path.join(import.meta.dirname, 'sync-zoznam.mjs'), '--piesne', songs, '--zdroj', dir];
    zdroj(10);
    assert.match(execFileSync('node', args, { encoding: 'utf8' }), /10 v zozname \(10 nových.*1 spojených/);
    assert.match(execFileSync('node', args, { encoding: 'utf8' }), /10 v zozname \(0 nových, 0 presunutých, 0 skrytých\)/);
    assert.ok(fs.readdirSync(dir).some((f) => /^zoznam\.sqlite\.bak-\d{4}-\d\d-\d\d-pred-sync$/.test(f)));
    zdroj(3);
    const r = spawnSync('node', args, { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--naozaj/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
