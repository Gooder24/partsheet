# Partsheet: dizajnový kontrakt

Smer Šanón vybral Karchi 31. 10. 2026. Jediný zdroj je `ds.mjs`: tokeny, písma, hlavička so záložkou módu,
zoznamy, polia, tabuľky, stavy, slohy, mobilný rám a tlačová strana. `partsheet.mjs` (landing, Akordy,
tlač) aj `obrazovky.mjs` (všetko ostatné z main) ho importujú. Keď chýba token alebo komponent, pridá sa
sem a do `ds.mjs`, nie do jednej obrazovky. Kontrola: `node ~/.work/karchi-skills/avoid-ai-design/scripts/detect.mjs partsheet.html obrazovky.html`
(31. 10.: 0 nálezov).

## Svet

Šanón s plastovými rozraďovačmi na stole. Stôl je pozadie, list papiera je obsah a rozraďovač je mód.
Celý jazyk na jednom obrázku: `out/obr-00-jazyk.png`.
Záložka módu vyrastá z linky pod hlavičkou a je zároveň tlačidlo značky, teda jediný prepínač módov
(Alt 1 až 4). Do Spevníkov, čiže do správy, sa ide len cez ňu.

## Farby

| Token | Hodnota | Jediná úloha |
|---|---|---|
| `--stol` | #E8ECEC | pozadie, stôl pod šanónom |
| `--papier` | #FFFFFF | list: pieseň, formulár, tabuľka na papieri |
| `--toner` | #15181C | všetok text, hlavné tlačidlo, vybraná voľba na papieri |
| `--sivy` | #545C63 | vedľajší text, AA na papieri aj na stole |
| `--linka` | #CDD4D8 | okraje listov, oddeľovače, rámiky polí |
| `--diera` | #C3CBD0 | dierky v listoch |
| `--texty` `--akordy` `--noty` `--spevniky` `--zoznam` | #F4C430 #7FB2EE #9CCB74 #F39A8A #8FB9A8 | len mód: záložka, linka pod hlavičkou, výsek na tlači, jemné podfarbenie zhody alebo miesta pre pustenie (`color-mix` 14 až 45 %) |
| `--akordy-tlac` | #1D5DAE | akordové riadky v editore zápisu |
| `--chyba` | #B42318 | len chyby a povinné pole |
| `--lahka` `--stredna` `--tazka` | #1E8449 #B87400 #C62F28 | len stĺpiky obtiažnosti, ako v main zelená, žltá a červená (grafika, 3 : 1 aj na stole) |
| `--st-done` `--st-review` `--st-plan` `--st-work` `--st-edge` `--st-none` | #1E8449 #C85A00 #1D5DAE #B87400 #9E4A4A #6B737A | len stav piesne v Zozname: bodka a jemné podfarbenie štítku, vždy s názvom stavu |
| YouTube | #FF0000 | len logo YouTube v tlačidle, nie naša farba |
| `FARBY` v `lib/program/den.ts` | #1E8449 #6A3FA5 #FFFFFF #C62F28 #E58FB0 | len prúžok liturgickej farby dňa pri omši a chválach (`.farba`), vždy s názvom farby v texte alebo v titulku |

Farba módu nikdy nie je farba textu ani farba dát. Stĺpce v Zázname sú sivé.

### Farba prezývky

Jediná farba, ktorú si volí človek, a to od levelu 20 (`NICK` v `ds.mjs`). Farbí jeho meno, číslo a pruh
levelu a jeho mriežku aktivity, nič iné. Pod levelom 20 je meno tónerové a výber sivý a zamknutý.

| Meno | Hodnota | Kontrast na papieri a na stole |
|---|---|---|
| Tóner | #15181C | 17,8 a 15,0 |
| Malina | #AD2A68 | 6,3 a 5,3 |
| Med | #8A5A00 | 5,9 a 5,0 |
| Mach | #56661A | 6,3 a 5,3 |
| Smrek | #1E6B47 | 6,5 a 5,4 |
| Tyrkys | #0E6B78 | 6,2 a 5,2 |
| Jazero | #1F57B5 | 6,8 a 5,7 |
| Slivka | #6A3FA5 | 7,3 a 6,2 |

Tehlovočervená v palete nie je, meno by vedľa `--chyba` vyzeralo ako chyba. Nová farba musí mať AA na papieri aj na stole.

### Farba tagu

Tag má farbu svojej skupiny (`TAG_GROUPS`, `tag()` v `ds.mjs`), skupiny a ich farby nastavuje správca v Nastaveniach
› Stránka › Tagy (`obr-13-stranka`). Farby sú z palety prezývok bez tónera: text je farba skupiny, pozadie 12 % z nej,
všetko AA. Tag bez skupiny je sivý. Návrh skupín z dumpu: Omša (Slivka), Nálada (Malina), Hra a spev (Tyrkys),
Žáner (Med), Obdobie (Mach), Téma (Jazero); 108 tagov v skupinách, 86 zriedkavých bez skupiny. Farba je na skupine,
nie na každom zo 194 tagov, aby sa dala udržať a aby farba niečo znamenala.

## Písmo

- **Atkinson Hyperlegible Next** 400/700: text a piesne. Pieseň v Akordoch 21 px na desktope a 22 px na mobile,
  Texty 21 px a 22 px, bežný text 15,5 až 17 px, pomocný text 13,5 až 14,5 px.
- **Sofia Sans Condensed** 700/800: nadpisy (stránka 46 px, sekcia 21 až 25 px), čísla v tabuľkách, dátumy
  v zoznamoch, číslice v ovládačoch (`.num`).
- **Sofia Sans Extra Condensed** 800: veľké čísla, teda poradie piesne v playliste a čísla slôh.
- **Atkinson Hyperlegible Mono**: len editor zápisu, kde akordy musia sedieť po znakoch.

Atkinson má len preškrtnutú nulu. V bežnom texte ostáva, v ovládačoch a tabuľkách sú číslice v Sofii.

## Tvar a pohyb

- Rádius: ovládače 10 px (malé 9 px), menu 12 px, tagy 7 px, zaškrtávacie políčka 6 px. Listy papiera majú ostré
  rohy, lebo sú papier. Všetko, čo sa stláča, je zaoblené.
- Rámik ovládača 1,5 px `--linka`, okraj listu 1 px. Tieň má len zdvihnutý predmet (otvorené menu, ťahaný riadok):
  `6px 6px 0 rgba(21,24,28,.12)`, bez rozmazania.
- Rozostupy 4, 6, 8, 10, 12, 14, 16, 22, 24, 30 a 40 px.
- Pohyb 120 ms ease-out, len farba rámika, podfarbenie a zdvih ťahaného riadku. Žiadne nekonečné animácie.

## Rozloženie

- Desktop: hlavička 66 px a 4 px linka módu. Vľavo stĺpec 316 px s kontextom (playlist, výsledky hľadania,
  kapitoly spevníka, sekcie Spevníkov, sekcie Nastavení). Vpravo list alebo obsah na stole.
- Mobil 390 px: hlavička 58 px so záložkou, dole lišta Ďalej alebo Späť s veľkými tlačidlami.
- Tlač A4: hlavička strany, výsek s názvom partu na okraji, dierky, číslo piesne a tónina pri názve.

## Pravidlá komponentov

- **Kde som:** aktuálny riadok na stole je biely list s linkou (`[aria-current]`). Na papieri je vybraná voľba
  tónerová (`.seg`). Iné zvýraznenie výberu neexistuje.
- **Dierky** (`.holes`) majú len listy, ktoré sa dajú vytlačiť: pieseň, náhľad pieseň v knižnici a strana tlače.
- **Stavový štítok** (`.mk`, prerušovaný rámik) sa ukazuje len pri skutočnom stave: neuložené zmeny, neskontrolovaná
  pieseň, zamknutá verzia. Tagy sú farebné čipy podľa skupiny (vyššie).
- **Slohy:** číslo slohy je na okraji ako v kancionáli, refrén má R. Pri opakovaní refrénu je sivo len jeho prvý riadok.
  Zalomený riadok textu má predsadenie. Slohy bez akordov sa v Akordoch nespájajú do jedného odseku.
- **Tabuľky:** linky bez zebry, čísla zarovnané vpravo v Sofii.
- **Stavy:** hover, `:focus-visible` 3 px, active a disabled. Pri chybe je červený rámik a veta, čo robiť ďalej.
- **Ikony:** jedna sada, IconOven (MIT, 18 tisíc ikon, mriežka 24 px, ťah 1,5), lebo ako jediná má všetkých 9
  nástrojov z tabuľky `instruments` aj celé rozhranie. Logo YouTube je zo Simple Icons. Na doskách sú vybrané ikony
  v `icons/` (`node tools/icons.mjs`), v appke cez `unplugin-icons` a `@iconify-json/iconoven`, takže do stránky ide
  len to, čo sa použije. Vlastné tvary sú len dva: stĺpiky obtiažnosti a záložka módu. Ikony sa nekreslia ručne
  (Karol 31. 10.: „tie ikony sú hrozné“). Vedľa textu sú sivé, farbu má záložka módu, obtiažnosť a logo YouTube.
  Kde sa vyberá (editor, Môj part), je pri ikone vždy aj slovo (`instrChip`).
- **Obtiažnosť:** tri stĺpiky vo farbe stupňa (`diffIcon`), so slovom `diffLabel`. V editore je výber z tých istých
  troch značiek (`dseg`), nie rozbaľovací zoznam, aby úprava vyzerala ako pieseň.
- **Riadok piesne** (knižnica, hľadanie, mobil): názov, potom `18+` a `na kontrolu`, vpravo oko so zobrazeniami. Pod ním
  interpret a kategória, vpravo ikony nástrojov, farebná obtiažnosť a zámok, ak pieseň vidí len skupina. Verejná
  pieseň nemá žiadnu značku, je to bežný stav. Potom riadok so zhodou a farebné tagy.
- **18+** je plná tónerová značka s bielym textom: nie je to tag ani stav, je to upozornenie na obsah, preto sa
  nepodobá ani na čip tagu, ani na prerušovaný stav. Detektor AI vzorov si ho mýli so „stat strip“, preto je
  v `obrazovky.mjs` `avoid-ai-design-ignore-file: L4`.
- **Editor piesne:** Názov, Interpret (s „bez interpreta“), Kategória, Obtiažnosť, Nástroje, Tagy, YouTube a tri
  prepínače vedľa seba: Verejná, Obsah 18+, Na kontrolu. Pôvodný interpret, Prekladateľ a Pôvod akordov Karol
  31. 10. zrušil, v Partsheete nie sú.
- **Tlačidlo do iného módu** nesie záložku toho módu (`modeIcon`), napr. modrá pri Upraviť v Akordoch.
- **Posun textu** (`autoscroll`) je v každom zobrazení piesne: Texty, Akordy, Noty aj mobil. Spustí ho medzerník,
  rýchlosť 1 až 5 menia šípky hore a dole.
- **Ľudia:** fotka v krúžku, bez fotky prvé písmeno na `--linka`. Meno v jeho farbe, level je číslo v Sofii a pod ním
  tenký pruh k ďalšiemu levelu. Level n potrebuje 25 × n² XP (L10 = 2 500, L20 = 10 000, L30 = 22 500).
- **Zoznam** (`/zoznam`): riadok má pozíciu, názov, interpreta, štítky `✓ Spotify` a `✓ YT` (čiarkovaný, keď odkaz chýba), stav a jedno
  tlačidlo s ďalším krokom. Vedľa je otvorená pieseň, na mobile nahradí zoznam. Hore je pás s postupom, týždenným cieľom a levelom.
- **XP** oznámi krátky tmavý lístok dole („+25 XP · Pieseň overená s nahrávkou“) a po chvíli zmizne. Žiadne konfety ani odznaky.
- **Mriežka aktivity** na profile: rok po týždňoch od pondelka, päť stupňov (0, 1–2, 3–6, 7–19, 20+) vo farbe
  prezývky, vedľa séria teraz, najdlhšia séria a aktívne dni.
- **Zmeny** (`feed`): po dňoch, v každom riadku fotka, kto, čo a čas. Dávka rovnakých akcií je jeden riadok
  („pridal do wishlistu 19 prianí“), pridanie a hneď úprava tej istej piesne tiež.
- **Nedokončené veci** dostanú hviezdičku a vetu pod sebou, napr. Filtre* v knižnici.
- **Nastavenia** sú jedno miesto: Účet (Profil s farbou prezývky, Môj part, Vzhľad, Prihlásenie, API tokeny) pre
  každého a pod ním Stránka (Skupina, Tagy, Kategórie, Nástroje, Záloha) len pre správcov. Prepínač „zobrazenie
  správcu“ z main zaniká, nástroje správcu ukazuje rola. „Rozšírené zobrazenie“ je teraz „Podrobný zoznam piesní“.
- **Mobil v Akordoch:** pieseň z hľadania má pod menom obtiažnosť, nástroje a tagy, pod tým Znie v a Capo, dole Späť
  a posun. Tlačidlo Aa otvorí panel Zobrazenie: tónina, capo s vetou „akordy hráš z tvarov…“, písmo, téma, Upraviť
  a YouTube (`obr-m5-akordy`, `obr-m6-akordy-aa`).

## Mapa main → Partsheet

| Dnes v main | V Partsheete | Obrázok v `out/` |
|---|---|---|
| `songs.php`: zoznam, filtre, hľadanie | Knižnica v móde Texty, Akordy alebo Noty, hľadá aj v textoch | `obr-01-kniznica`, `obr-m1-hladanie` |
| `song.php`: zobrazenie a info | pieseň v móde a panel O piesni so všetkými poľami | `obr-02-texty`, `partsheet-app`, `obr-m2-texty`, `obr-m5-akordy`, `obr-m6-akordy-aa`, `partsheet-mobil` |
| `song.php`: úprava | Upraviť pieseň (v Akordoch), zápis a živý náhľad | `obr-04-upravit` |
| nové | Noty, part pre nástroj, transponujúce nástroje | `obr-03-noty`, `obr-m3-noty` |
| `index.php` | Spevníky › Prehľad: tabuľka spevníkov a zmeny po dňoch | `obr-05-prehlad` |
| `songbooks.php`, `songbook.php`, `create_songbook.php` | Spevníky: kapitoly, poradie ťahaním, tlač partu, zamknutie verzie, PDF | `obr-05-prehlad`, `obr-06-spevnik` |
| `groups.php`, `group.php`, `users.php` | Spevníky › Rebríček: fotky, levely, farby prezývok, heslo skupiny | `obr-07-rebricek` |
| `wishlist.php` | Spevníky › Wishlist, prianie sa dá rovno založiť ako pieseň | `obr-08-wishlist` |
| `user_settings.php` | Nastavenia › Účet: profil s fotkou a farbou prezývky, Môj part, Vzhľad, Prihlásenie so zariadeniami, API tokeny | `obr-09-nastavenia` |
| nové (časť `admin/`) | Nastavenia › Stránka: skupiny tagov a ich farby, zlúčenie podobných tagov, registrácia | `obr-13-stranka` |
| `admin/log.php`, `admin/stats.php` | Spevníky › Záznam | `obr-10-zaznam` |
| prihlásenie, `register_user.php` | Prihlásenie a Nový účet s heslom skupiny | `obr-m4-prihlasenie` |
| `about.php` | landing | `partsheet-landing` |
| `admin/songs.php` | Spevníky › Piesne, teda Knižnica s filtrom neskontrolované | zatiaľ nekreslené, skladá sa z `obr-01` |
| `user.php` (profil) | Profil: level, mriežka aktivity, séria, farba prezývky | `obr-11-profil` |
| `admin/anketa*`, `anketa/` | Ankety | zatiaľ nekreslené |
| `plan/`, `skautskemesto/` | jednorazové stránky akcií, mimo appky | — |
| nové | Dizajnový jazyk: farby, písmo, tvar, ikony, komponenty | `obr-00-jazyk` |
| nové | Ukážka dátovej chyby s nedeliteľnými medzerami | `obr-12-nbsp` |

Dáta pochádzajú z dumpu živej DB z 23. 6. 2026 a z Karolových piesní. XP sú prepočítané pravidlami
zo `sql/xp_events.sql` (pieseň 50, úprava 10, anketa 250).

## Čo návrhy odhalili v dátach (na migráciu v E0)

- 99 z 822 piesní má v texte 1 968 nedeliteľných medzier (U+00A0) z kopírovania zo supermusic, ukážka je
  `obr-12-nbsp`. Na mobile nechávajú slová samé na riadku a robia dvojité medzery. Beta ich pri hľadaní zvládne
  vďaka `utf8mb4_unicode_ci`, kým za nimi nestojí ešte obyčajná medzera, SQLite ich nezvládne vôbec. Migrácia ich
  vymení za medzeru znak za znak (akordy nad textom ostanú na mieste), hľadá sa v očistenej kópii textu a editor
  ich odstráni pri vložení.
- 8 názvov piesní a 1 interpret končia zatúlanou úvodzovkou (`Neopustíš "`) alebo prázdnym párom `""`, ide o pozostatok importu.
- 78 piesní nemá interpreta naschvál: Karol tak značil nedokončené piesne, lebo sa nedali označiť inak. V editore
  sú preto dve veci zvlášť: **bez interpreta** (ľudová, koleda, neznámy autor) a **na kontrolu** (nedokončená).
  Migrácia má tých 78 prejsť s Karolom a rozdeliť ich medzi tieto dva stavy.
- Tobiášov spevník patrí účtu 34, ktorý už neexistuje. Prehľad ukazuje „zmazaný účet“.
- Jakub má dva účty (JakubOriesek a Oriešek).
- `login_tokens` sa nikdy nemažú: Karel ich má 29, platné 4. Migrácia prenesie len platné a nová appka si k prihláseniu
  uloží aj zariadenie, aby sa dalo odhlásiť po jednom.
- Tagy majú preklepy a dvojice: pekná 56 a pekna 3, detská 41 a detské 13, balada 8 a balad 5, pochmúrna 20 a pochhmúrna
  1, smutná 17 a smutný 1. Zlučuje ich správca v Nastaveniach › Stránka › Tagy.
- Stĺpce `original_artist`, `translator` a `chord_source` (pribudli v main po júnovom dumpe) sa do Partsheetu
  neprenášajú, Karol ich zrušil.
