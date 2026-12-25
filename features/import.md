# Import piesní

Prihlásený v Akordoch klikne **Importovať** vedľa „Nová pieseň“.

- **Text:** vloží dve piesne oddelené `---`, prvú s akordmi nad textom a capom, druhú s akordmi v texte (`[D]Ráno`).
  Po Importovať vidí pri oboch „Uložená na kontrolu: názov – interpret“ a na konci „Hotovo, uložené piesne: 2.“
- **Súbor:** vyberie .txt uložený v starom kódovaní Windows (CP1250); pieseň sa uloží s háčikmi správne.
- **Fotka:** vyberie jednu alebo viac fotiek spevníka z mobilu či počítača (jedna strana aj dvojstrana), prípadne dopíše
  interpreta. Každá pieseň z fotky sa uloží s akordmi nad správnymi slovami, refrénom, autorom a capom; pieseň, ktorá
  pokračuje na ďalšej fotke, je jedna. Keď sa slovo nedalo dobre prečítať, stojí v piesni ako „[slovo?]“ a vidí „skontroluj slová…“; pri fotke bez
  piesne alebo nad denný limit vidí, ktorá to je a prečo.
- Nahrávka väčšia než 512 kB sa odošle (hlasovka, mp3).
- **Nahrávka** (odkaz na YouTube či Chordify, alebo zvukový súbor): pieseň príde v tvare spevníka. Text je v jazyku,
  v ktorom sa spieva (slovenčina, čeština, angličtina), akordy stoja nad prvou slohou a refrénom, refrén je raz celý a potom
  len „®“, capo je vybrané. Keď si prepis niečím nie je istý, import napíše „Skontroluj: …“ a pri slovách „skontroluj slová…“.
- **Odkaz:** pod tlačidlami vidí overené stránky, každú s ikonou, odkazom a tým, čo z piesne prečíta (Worship Leader, ProScholy,
  4334.sk, Mládežnícky spevník, Brnkni, YouTube, Chordify), a zvlášť Supermusic a Pisnicky-akordy, odkiaľ treba
  pieseň skopírovať. Pieseň z Worship Leader má po importe akordy nad slabikami, refrén, interpreta, capo aj video.
- Klik na uloženú pieseň otvorí ju: akordy stoja nad textom, vpravo pri Viditeľnosti „bez kontroly, vidí ju každý“.
- Pieseň, ktorá už v spevníku je, sa druhý raz neuloží: „Už je v spevníku“. Keď je v spevníku bez akordov a import ich
  má, dostane akordy: „Doplnené akordy, na kontrolu“ (len od toho, kto ju pridal, alebo od správcu).
- **Text s údajmi:** pieseň s riadkami `Interpret:`, `Autor:`, `Kategória:`, `Zdroj:`, `Tagy:` (jeden tag, ktorý Partsheet má, a jeden,
  ktorý nemá) a `Predohra: G C D G` sa uloží s interpretom, kategóriou (napr. `Ľudovky` – viditeľnou aj vo filtri knižnice) a tagom; pri vymyslenom tagu vidí „tagy, ktoré Partsheet nemá,
  vynechané“. V piesni stojí „Autor: …“ a „Predohra“ nad akordmi predohry.
- **Rôzne piesne s rovnakým názvom a verzia zo zdroja:** dve rôzne piesne s rovnakým alebo očíslovaným názvom sa uložia ako samostatné piesne. Keď import so zdrojom (`Zdroj:` alebo pole Zdroj) narazí na pieseň, ktorá už v spevníku je s akordmi, pôvodná verzia ostane prvá a funkčná, ale pri piesni pribudne prepínač na verziu zo zdroja (aj v editore).
- **Refrény so zmenenými akordmi:** pri opakovanom refréne, kde sa menia akordy alebo poradie akordov, import refrén neskráti na `®`, ale nechá celý text aj s akordmi.
- Noty v zápise ABC (od `X:` po prázdny riadok) sa k piesni uložia len vtedy, keď sedia všetky takty; inak import povie,
  ktoré takty nesedia. Editor nôt píše to isté nad osnovou („Nesedia takty: takt 2 má 5/4 namiesto 4/4“).
- Video z YouTube sa uloží len vtedy, keď má v názve názov piesne a v názve alebo kanáli interpreta; inak „bez videa“.
- Bez prihlásenia ho Importovať pošle na prihlásenie.

Odkazy a nahrávky (YouTube, Chordify cez spevnik-audio na asuse) potrebujú sieť a tú kontrola nepoužíva. Na skutočných
stránkach ich skúša `node scripts/import-live.ts`: prejde len vtedy, keď každá stránka dá všetko, čo o nej zoznam sľubuje.
