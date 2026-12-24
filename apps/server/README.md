# partsheet-server

Server Partsheetu v Ruste: tie isté adresy, dáta a súbory ako `apps/web/serve.js`. Stránky ostávajú vo Svelte
(`apps/web`) a kreslí ich prehliadač.

Je to pokus na vetve `t3/rust-server`, nie to, čo beží na partsheet.dvoriste.xyz. Zodpovedá `main` po `247f796`
(24. 12. 2026). Neskoršie zmeny servera v TypeScripte tu nie sú; prvá je menšia databáza bez stĺpca `songs.lyrics`
(„perf(db): half the database“), s ktorou tento server nepôjde, kým sa to doň neprenesie.

## Spustenie

    pnpm build && node apps/server/kostra.mjs      # stránka a build/kostra.json, čo o nej server potrebuje vedieť
    cargo build --release --manifest-path apps/server/Cargo.toml
    cd apps/web && PORT=… HOST=127.0.0.1 PARTSHEET_DB=… ../server/target/release/partsheet-server

Premenné prostredia sú tie isté ako pri Node: `PORT`, `HOST`, `ORIGIN`, `PROTOCOL_HEADER`, `BODY_SIZE_LIMIT`, `PARTSHEET_DB`,
`PARTSHEET_AUDIO_URL`, `SPEVNIK_URL`, `SPEVNIK_CATEGORY`. Navyše `PARTSHEET_BUILD` (priečinok stránky, inak `build`).

## Ako je to postavené

- Jedno vlákno, ako v Node (`main.rs`): stav je v `thread_local!`, nič nemá zámok. Handler beží celý naraz; na sieť sa
  čaká cez `ev::aside`, na disk a databázu nie.
- `kit.rs` robí to, čo SvelteKit: nájde cestu, spustí `load` alebo akciu a odpovie stránkou, dátami (`/__data.json`) alebo
  výsledkom akcie. Stránka má prázdne telo a svoje dáta; obsah nakreslí prehliadač.
- `ev.rs` je to, čo cesta dostane a čo vráti. `routes/*.rs` sú stránky a adresy, `src/*.rs` to, čo v TypeScripte robia
  `lib/server/*.ts`, `shared/` to, čo server zdieľa so stránkou (`lib`, `packages/engine`).
- `js.rs` nahrádza správanie JavaScriptu, na ktorom záleží: dĺžky v UTF-16, `Number()`, regulárne výrazy (`re!`),
  slovenské radenie, poradie kľúčov v JSON.
- Chyba v SQL alebo v súbore je `panic!`: tá jedna požiadavka skončí ako 500 a dôvod je v logu.

## Čím sa odpovede líšia od Node

Testy `apps/web/http/` bežia proti obom serverom (`pnpm test:http`, `SERVER=rust pnpm test:http`) a všetky funkcie
z `features/` tiež (`SERVER=rust node features/run.ts`). Stav, presmerovania, cookies a dáta sú rovnaké. Toto nie je:

| Rozdiel | Prečo |
| --- | --- |
| HTML má prázdne telo, len hlavičku, názov a dáta. Obsah, ikona a manifest pribudnú, až keď nabehne skript | Svelte vie kresliť len JavaScript. Vracajúci sa návštevník dostáva takú prázdnu stránku už dnes zo service workera (`/obal`), prvá návšteva vidí text neskôr. Kým ikona nie je v hlavičke, prehliadač si vypýta aj `/favicon.ico` (404) |
| Kľúče dát v HTML sú v úvodzovkách, polia s `undefined` chýbajú | dáta zapisuje `serde_json` |
| `__data.json` má inú dĺžku, obsah po rozbalení je rovnaký | devalue v Node zlučuje rovnaké objekty podľa identity, Rust podľa hodnoty nie |
| `etag` a `content-length` stránok sú iné; prázdna odpoveď má `content-length: 0`, nie `chunked` | iné telo, iný HTTP server |
| `/_app/env.js` nie je | stránka nemá žiadne verejné premenné prostredia, nič ho nevolá |
| `/platno/…/pozadie/constructor` je 400, v Node 500 | Node tam siaha na zdedenú vlastnosť objektu, je to jeho chyba |
| `?strana=Infinity` a čísla od 9e15 sa vypíšu inak | iný zápis veľkých čísel; stránka také neposiela |
| Polovica emoji na hranici povolenej dĺžky sa zahodí a JSON s ňou sa odmietne | text v Ruste je vždy platné UTF-8 |
| Nečitateľné telo akcie, ktorá formulár nečíta, je 500, v Node presmerovanie | telo sa číta skôr, než sa akcia vyberie |
| Požiadavky, aké prehliadač neposiela: nad 100 hlavičiek je 431, `<` alebo `"` v adrese 400, z dvoch hlavičiek `Origin` platí prvá, JSON vnorený nad 128 úrovní sa odmietne, `TRACE`, `//` a `/__route.js` odpovedia inak | iný HTTP server a parser |
| Pokazený záznam v `platna.json` zastaví všetky plátna, v Node len to jeho | Rust číta súbor naraz; radšej chyba v logu ako tiché zahodenie záznamu pri ďalšom uložení |
| Kódy nových plátien a časy uloženia | náhodné, resp. podľa hodín |

## Merania

24. 12. 2026 na asuse, kde vtedy bežalo aj iné, kópia skutočnej databázy (1 468 piesní), stredná
hodnota z piatich kôl, v ktorých sa servery striedali. Stavba Rustu bežala na slabšom e540, 2 úlohy naraz.

| | Node | Rust |
| --- | --- | --- |
| Pamäť v pokoji (RSS) | 88 MB | 13 MB |
| Pamäť po stovkách stránok | 303 MB | 33 MB |
| Najviac pamäte, keď spevník sťahuje 5 telefónov naraz | 163 MB | 56 MB |
| Štart po prvú odpoveď | 181 ms | 24 ms |
| Pieseň / zoznam piesní / hľadanie | 4,7 / 30 / 10,6 ms | 3,4 / 19 / 9,7 ms |
| Prvý text na telefóne pri prvej návšteve (pieseň, 4G) | 0,5 s | 1,0 s |
| Program, ktorý treba na serveri | Node 127 MB | 14 MB |
| Riadky servera | 5 730 | 13 605, z toho 1 511 opakuje kód stránky |
| Stavba načisto | 12 s | 12 s a 7,5 min |
