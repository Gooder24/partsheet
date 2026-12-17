# Import piesní

Prihlásený v Akordoch klikne **Importovať** vedľa „Nová pieseň“.

- **Text:** vloží dve piesne oddelené `---`, prvú s akordmi nad textom a capom, druhú s akordmi v texte (`[D]Ráno`).
  Po Importovať vidí pri oboch „Uložená na kontrolu: názov – interpret“ a na konci „Hotovo, uložené piesne: 2.“
- **Súbor:** vyberie .txt uložený v starom kódovaní Windows (CP1250); pieseň sa uloží s háčikmi správne.
- **Odkaz:** pod tlačidlami vidí overené stránky, každú s ikonou, odkazom a tým, čo z piesne prečíta (Worship Leader, ProScholy,
  4334.sk, Mládežnícky spevník, Brnkni, YouTube, Chordify), a zvlášť Supermusic a Pisnicky-akordy, odkiaľ treba
  pieseň skopírovať. Pieseň z Worship Leader má po importe akordy nad slabikami, refrén, interpreta, capo aj video.
- Klik na uloženú pieseň otvorí ju: akordy stoja nad textom, vpravo pri Viditeľnosti „na kontrolu, vidí ju každý“.
- Pieseň, ktorá už v spevníku je, sa druhý raz neuloží: „Už je v spevníku“.
- Bez prihlásenia ho Importovať pošle na prihlásenie.

Odkazy a nahrávky (YouTube, Chordify cez spevnik-audio na asuse) potrebujú sieť a tú kontrola nepoužíva. Na skutočných
stránkach ich skúša `node scripts/import-live.ts`: prejde len vtedy, keď každá stránka dá všetko, čo o nej zoznam sľubuje.
