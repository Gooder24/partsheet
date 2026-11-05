# Partsheet: dlhé riadky – 5. 11. 2026

## Automatické overenie vykonané autorom opravy

Spustenie: `bash overenie/run.sh` v `/home/dell-latitude-e5440/partsheet`.

- Kontrola 1: prešlo vo WebKite aj Chromiu, na výšku aj na šírku. Všetky akordy Mesto spí vrátane D5# sú pod pôvodnými znakmi textu.
- Kontrola 2: prešlo, všetky štyri piesne sa zmestia v oboch orientáciách. Žiadne znaky sa nestratili, E(sus4) sa rozpoznáva.
- Kontrola 3: prešlo v oboch jadrách: prepínač, vnútorný horizontálny posun pri vypnutí, veľkosť písma, otočenie a reload so zachovaním nastavenia.
- Kontrola 4: prešlo: transpozícia a návrat na pôvodnú tóninu, slová sa nemenia. Engine preveruje aj zátvorky a basové tóny.
- Kontrola 5: prešlo: 414 piesní × 5 šírok = 2070 kombinácií bez presahu počtu stĺpcov a bez stratených znakov. 9 testov engine + 33 testov web, 0 chýb a 0 varovaní kontroly typov; produkčný build prešiel. Report: [výsledky](2026-11-05/index.html), [testy](2026-11-05/tests.log), [typy](2026-11-05/types.log), [build](2026-11-05/build.log).
- Kontrola 6: prešlo vo WebKite aj Chromiu na výšku aj na šírku. Poznámka Hymna… sa oddelí od prvého akordu; všetky akordy Svetlo sveta sú nad pôvodnými znakmi textu.

V reporte sú screenshoty zo všetkých 16 kombinácií pieseň/jadro/orientácia a screenshoty i videá nastavení. Nasadené na https://partsheet.dvoriste.xyz, služba `partsheet-demo` po reštarte aktívna.

## Čo sa nedalo overiť

- Nezávislé overenie: pôvodne zlyhalo na limite API, dokončené neskôr, pozri sekciu *Nezávislý verdikt* nižšie.
- Fyzický iPhone: **nedá sa overiť**. Testy používajú WebKit s profilom iPhone 15, nie skutočné iOS zariadenie.

## Regresie

Testy najprv zlyhali na D5#, zátvorkových kvalitách, párovaní poznámky Hymna… a vynechanej prázdnej textovej línii pri akordoch za koncom slov. Po opravách prešli. Kontrola zachovania znakov používa inventár znakov, pretože zalamovanie zámerne prekladá úseky akordov a textu; poradie a poloha akordov sú samostatné kontroly podľa originálu.

## Nezávislý verdikt (Claude Opus 5.5 ako verifikátor, 5. 11. 2026 12:40–12:55)

Zdrojový kód som nemenil a nič som nenasadil. Zdroje sú rovnaké ako pri autorovom behu (59 súborov, sha256 sa zhoduje s `2026-11-05/nezavisle/source-sha256.json`), služba `partsheet-demo` beží od 12:08. Spustil som `bash overenie/run.sh` (19/19 prešlo), vlastný orákulový skript `overenie/independent.mjs` proti živej stránke (70 krokov, 66 prešlo, 4 zlyhali; `2026-11-05/nezavisle/results.json`, `run.log`) a sondy v `2026-11-05/nezavisle/sondy/`. Orákulum neimportuje kód aplikácie: akordy aj ich polohu počíta zo zdrojového textu v `data/duchovne.sqlite`.

| # | Verdikt | Dôkaz |
|---|---|---|
| 1 | **prešlo** | Mesto spí: WebKit aj Chromium, šírky 320, 360, 375, 430, 568, 667, 852 a znovu 320 (rôzne poradie otáčania), stránka ani riadok nepresahujú, poradie znakov textu a poloha každého akordu vrátane D5# sedí s originálom. `nezavisle/results.json` (kroky „100113 resize“), `webkit-portrait-100113.png`, `webkit-landscape-100113.png`, `chromium-portrait-100113.png` |
| 2 | **prešlo** | Svetlo sveta, Baránok Boží – Kanon, Je krásny deň: rovnaké šírky v oboch jadrách, nič nepresahuje, žiadny znak sa nestratil, E(sus4) je akord. `nezavisle/results.json`, `webkit-*-{100211,501,151}.png`, `chromium-*-{100211,501,151}.png` |
| 3 | **prešlo** | Prepínač ovládaný klávesnicou (Space), vypnutie vráti 17 px a vnútorný vodorovný posun, stránka ostane široká ako displej; reload zachová vypnutie; písmo až po 34 px a dole po 13,6 px, opätovné zapnutie sa zmestí pri 568/320/430/852/320; reload zachová zapnutie aj veľkosť; s aktívnym service workerom. Potiahnutie prstom po posúvateľnom riadku nepreskočí na ďalšiu pieseň (`swipe.ts` najprv posúva text) – overené len čítaním kódu. `nezavisle/{webkit,chromium}-off-large.png`, `-fit-large.png`, autorove videá v `2026-11-05/video/` |
| 4 | **prešlo s výhradou** | Mesto spí +1 a späť: D→D#, Dmaj7→D#maj7, Hm→Cm, Em→Fm, A7→B7, D5#→D#5#; slová sa nemenia, po návrate je text zhodný s originálom, transpozícia prežije reload. Zátvorky a basy (Svetlo +1): E(sus4)→F(sus4), D/A→D#/B, A2/C#→B2/D, A4/H→B4/C. Výhrada nižšie (posun akordu o stĺpec). |
| 5 | **prešlo** | 414 piesní × 5 šírok = 2070 kombinácií bez presahu a bez straty znakov (`2026-11-05/results.json`); engine 9/9, web 33/33 (`tests.log`), svelte-check 0 chýb 0 varovaní (`types.log`); produkčný build v kópii mimo živej inštalácie prešiel (`nezavisle/build-fresh.log`, zdroje odvtedy nezmenené). |
| 6 | **prešlo** | Hymna… ostane samostatne, A patrí k „Ten, ktorého…“, všetky akordy Svetlo sveta sú nad pôvodnými znakmi v oboch jadrách na výšku aj na šírku. `webkit-portrait-100211.png`, `webkit-landscape-100211.png`, `chromium-portrait-100211.png` |

### Zistenia a výhrady

1. **Transpozícia posúva akordy o stĺpec aj tam, kde je miesto (engine, nie zalamovanie).** `transposeChordLine` uberie predĺženie len z najbližšej medzery; ak má jednu medzeru, rozdiel zahodí a všetky ďalšie akordy v riadku ostanú posunuté doprava. Príklad Svetlo +1: `D/A E(sus4)          E` → `D#/B F(sus4)          F`, F je o znak ďalej od slabiky. V Mesto spí sa to týka len koncového `D# B7` za koncom textu (nevyhnutné). V databáze sa to pri niektorom kroku transpozície prejaví v 129 zo 414 piesní (265 riadkov), v piesni 470 sa posun v riadku kumuluje na niekoľko stĺpcov. Rovnako sa správa aj verzia v HEAD, takže nejde o regresiu tejto zmeny. Zalamovanie výsledok enginu presne zachováva (48/48 kombinácií jadro × šírka × pieseň × krok). `nezavisle/sondy/engine-shift.log`, `engine-drift-db.log`, `fit-vs-engine.mjs`; 4 zlyhania v `nezavisle/run.log` sú práve tento posun.
2. **Pri šírke 320 px (napr. iPhone SE 1. gen.) po transpozícii presahuje lišta tóniny.** Keď sa objaví „+1“ a tlačidlo „Pôvodná“, `div.key` siaha na 327 px: WebKit má stránku širokú 327/320 a „Pôvodná“ je orezané, Chromium oddiali celé zobrazenie. Pri 360 px a viac je to v poriadku. Text piesne sa zmestí aj pri 320. `nezavisle/overflow-webkit-320-transposed.png`, `sondy/overflow-320.cjs`.
3. **Kánon Baránok Boží:** zalamovanie zachová všetky znaky, ale medzery, ktoré v origináli posúvajú nástup 2. hlasu (CH2) pod CH1, sa rozdelia do riadkov, takže vizuálne zarovnanie hlasov sa stratí. Mimo znenia kontroly, len upozornenie. `webkit-portrait-501.png`.
4. Zdrojová mapa buildu sa nezhoduje len pri `favicon.svg` (32/33 zhoda, `nezavisle/build-source-match.json`); netýka sa tejto opravy.

### Čo som neoveril

- **Fyzický iPhone: nedá sa overiť.** Všetko bežalo vo WebKite s profilom iPhone 15 (Playwright, headless na Linuxe). Je to jadro Safari, nie iOS Safari: nezahŕňa skutočné otáčanie zariadenia, dynamický ostrovček, systémové písma iOS ani dotykové gestá. Otočenie je simulované zmenou viewportu.
- Ručné skúšanie cez preview nástroje T3 som nerobil; ručné scenáre (poradie, reload, klávesnica, malý displej) pokrýva Playwright v `independent.mjs` a sondách.
- Zo screenshotov som prezrel 13 z 18 v `2026-11-05/` (všetky WebKit na výšku, väčšinu na šírku, Chromium na výšku pre 100113 a 100211, Chromium 501 na šírku, oba settings); zvyšných 5 Chromium screenshotov pokrývajú strojové kontroly. Videá som nepozeral.

## Opravy po nezávislom verdikte (Claude Opus 5.5, 5. 11. 2026 popoludní)

Codex pri týchto opravách narazil na limit, dokončil som ich ja.

1. **Posun akordov pri transpozícii (výhrada 1): opravené v engine.** `transposeChordLine` teraz kladie každý akord na jeho pôvodný stĺpec. Doprava ho posunie len vtedy, keď predchádzajúci akord, ktorý sa predĺžil, potrebuje miesto (vždy aspoň jedna medzera), a ďalší akord je už zas na svojom stĺpci. Sonda `nezavisle/sondy/engine-drift-db.mjs`: predtým 129 piesní a 265 riadkov s posunom, ktorému sa dalo vyhnúť, teraz **0**. Nové testy sú v `packages/engine/test/chords.test.js`, engine prechádza 10/10.
2. **Lišta tóniny pri 320 px (výhrada 2): opravené.** `.song-page .key` sa zalamuje, takže „Pôvodná“ ide pod tóninu. Sonda `overflow-320.cjs` (WebKit aj Chromium, šírky 320, 360, 375 a 393, pred transpozíciou aj po nej) nenašla žiadny presah. `nezavisle/oprava-overflow-{webkit,chromium}-*-transposed.png`.
3. Znova spustené: kontrola typov 0/0, web 33/33, engine 10/10, `bash overenie/run.sh` 19/19 a `independent.mjs` 66/70.
4. **Zvyšné 4 kroky `independent.mjs` sa nedajú splniť.** Pri ±1 poltóne v Mesto spí (`D A7` → `D# B7`) a Svetlo sveta (`Dmaj7 Hm` → `D#maj7 Cm`, `D/A E(sus4)` → `D#/B F(sus4)`) sú akordy v origináli oddelené jedinou medzerou. Predĺžený akord by sa bez posunu toho ďalšieho zlial s ním. Orákulum vyžaduje presný pôvodný stĺpec. Všetky ostatné akordy týchto piesní sú na pôvodných znakoch.
5. Výhrada 3 (kánon, CH2 pod CH1) ostáva otvorená. Je mimo kontrol a rieši ju až zobrazenie viacerých hlasov.

Fyzický iPhone: stále **nedá sa overiť**, všetko bežalo vo WebKite s profilom iPhone.
