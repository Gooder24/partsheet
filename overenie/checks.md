# Dlhé riadky na telefóne

1. Otvorím Akordy → Mesto spí (100113), Aa, zapnem „Dlhé riadky zmestiť na displej“. Na výšku aj na šírku sa riadky zmestia, žiadny text ani akord nezmizne. Akordy vrátane D5# ostanú pod rovnakými znakmi textu ako v origináli.
2. Otvorím Svetlo sveta (100211), Baránok Boží – Kanon (501) a Je krásny deň (151). Zapnuté prispôsobenie nepresahuje displej na výšku ani na šírku; akordové riadky vrátane E(sus4) sa rozpoznajú. Overím aj Chromium.
3. V Aa prispôsobenie vypnem: pôvodné riadky a vybraná veľkosť písma sa obnovia, dlhé riadky možno posúvať vo vnútri piesne. Zapnem ho znovu, zmením veľkosť písma, otočím displej a obnovím stránku: text sa znovu zmestí a nastavenie ostane uložené.
4. Transponujem Mesto spí o poltón hore a späť. Akordy s alteráciami sa transponujú a stále ostanú pri svojom texte; slová piesne sa nemenia. Parentetické modifikátory (sus4, b5, maj7) a basové tóny sa zachovajú.
5. Automatické testy preveria zalamovanie všetkých 414 piesní v databáze pri telefónnych šírkach: výstup nepresahuje počet stĺpcov a nestráca znaky. Kontrola typov, testy engine/web a produkčný build prejdú.
6. Pri „Svetlo sveta“ ostane úvodná poznámka Hymna… samostatne, prvý akord A patrí k „Ten, ktorého…“. Akordy celej piesne zostanú nad pôvodnými znakmi, rovnako na výšku aj na šírku.

Spustenie: `bash overenie/run.sh`. Obrázky a strojové výsledky: `overenie/2026-11-05/`.
Skutočný iPhone nie je automatizovane dostupný: WebKit s profilom iPhone je simulácia jadra prehliadača.
