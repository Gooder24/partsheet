# Kalendár slávení

`apps/web/src/lib/server/kalendar.json` je kalendár, z ktorého „Nová omša alebo chvály“ vie, čo je za deň: deň, slávenie,
farba, obdobie, rok A/B/C, odkazy na čítania, o čom je evanjelium a témy na výber piesní. Siaha po 31. 12. 2037. Appka
z neho len číta, pri behu sa na nič nepýta.

Predĺžiť ho (pred rokom 2038) alebo opraviť:

1. Dni a stupne dá [romcal](https://github.com/romcal/romcal) (MIT). Je to cudzí kód, beží preto v jednorazovej VM:
   `sandbox run --net --image node:24 -- sh -c 'npm i --silent --no-audit --no-fund && node romcal.mjs 2026 2037' | grep -o 'JSON>.*' | cut -c6- > /tmp/romcal.json`
2. Mená, farby a odkazy na čítania nedieľ a sviatkov sú z kalendára KBS: `node kbs.ts /tmp/romcal.json /tmp/kbs` ich
   stiahne (s prestávkami) do `citania.json`. Texty čítaní v gite nie sú, majú vydavateľa: appka si ich pre jeden deň
   stiahne z lc.kbs.sk, až keď niekto ten deň otvorí v programe, a uloží vedľa databázy (`data/citania/<deň>.json`).
3. `evanjelia.txt` píše človek: o čom je evanjelium a ktoré témy z neho idú do výberu piesní.
4. `node postav.ts /tmp/romcal.json` to spojí. Kde sa romcal mýli, je to v ňom v `OPRAVY`; po predĺžení porovnaj s
   lc.kbs.sk každý presunutý sviatok a každý sviatok, ktorý padne na nedeľu.
