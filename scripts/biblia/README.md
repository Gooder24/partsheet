# Biblia

Appka číta Bibliu zo súboru `biblia.sqlite` vedľa databázy (`data/`, alebo kam ukazuje `PARTSHEET_BIBLIA`). Bez neho beží
ďalej, len bez Biblie. **Text do gitu nepatrí**, repo je verejné.

Je to slovenský katolícky preklad z [dkc.kbs.sk](https://dkc.kbs.sk). Práva má Spolok svätého Vojtecha, ktorý (podľa
licencie modulu SvkPS projektu SWORD) dovolil „using this texts of Bible in computer viewing programms, internet online
bibles and mobile devices“. Na texty čítaní dňa z lc.kbs.sk (`scripts/kalendar/README.md`) sa nikto osobitne nepýtal.

1. `node scripts/biblia/stiahni.ts <priečinok>` stiahne 1 334 kapitol, po jednej (asi pol hodiny); čo už je v priečinku,
   nepýta znova.
2. `node scripts/biblia/postav.ts <priečinok> <biblia.sqlite>` ich spojí a pridá hľadanie slov (35 750 veršov, 10 MB).
   Vypíše, čo mu nesedí. Čísla veršov, ktoré tento preklad vynecháva (napr. Mt 17, 21), medzi tým byť majú; inej
   chýbajúcej kapitole alebo veršu treba veriť, tak sa našli abecedné verše Nárekov.
3. Súbor patrí do `data/` na serveri; appka ho otvára len na čítanie.

## Iný preklad

Ďalší preklad je ďalší taký súbor vedľa prvého, `biblia-<značka>.sqlite` (malé písmená a číslice, napr. `biblia-ekum.sqlite`), s
tabuľkami zo `apps/web/src/lib/biblia/schema.ts` a s menom v tabuľke `preklad`. Po reštarte ho appka sama ponúkne pri
hľadaní v Biblii. Programy si pamätajú, z ktorého prekladu text je; keď sa hlavný súbor vymení, staré programy majú slová z
nového. Pred pridaním treba mať na preklad právo.
