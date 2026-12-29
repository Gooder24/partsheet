# Premietanie

Slová piesní na plátne alebo televízore v kostole, ovládané z tabletu alebo mobilu. Obrazovka je stránka
`/platno` v prehliadači počítača pri projektore; ovládač je **Premietanie** (`/premietanie`) u prihláseného.

- Na obrazovke pri projektore sa po otvorení `/platno` ukáže **kód** zo šiestich znakov. Prihlásený ho zadá v
  **Premietaní** (Pridať plátno) a plátno je odvtedy jeho: nájde ho tam aj nabudúce, s programom, ktorý mu nechal.
  Obrazovka si kód pamätá, po vypnutí a zapnutí je to isté plátno. Keď sa pri zapnutí nevie spojiť so serverom,
  skúša to sama, kým kód nedostane. Kto plátno pridal, ho aj pustí (Vzhľad a obrazovky, **Pustiť plátno**, po
  potvrdení): obrazovka potom ukáže nový kód a čaká na ďalšieho. Zrušiť v otázke nechá plátno aj program tak.
- Plátno môže patriť **miestu** (kostol, klubovňa): potom ide s miestom, nie s jedným zariadením, a **Premietať** pri
  jeho spevníku ide rovno naň (spolocenstva.md). Keď sú na plátne práve slová, iný program sa načíta až po potvrdení.
- **Program** je rad piesní. Načíta sa zo spevníka (Program zo spevníka, alebo **Premietať** na stránke spevníka), dá
  sa v ňom meniť poradie, vyradiť pieseň a **pridať** pieseň z knižnice, úryvok z Biblie, čítanie dňa alebo desiatok
  ruženca (slovo.md); pridané ide hneď za to, čo je práve na plátne.
- Pieseň je rad **dlaždíc**, jedna na každé stlačenie **Ďalej**, v poradí, ako sa spieva: opakovaný refrén či bridge
  je tam toľkokrát, koľkokrát zaznie. Ťuknutie na dlaždicu ju dá na plátno do sekundy. Dlaždica na plátne je tmavá s
  nápisom „na plátne“, tá, na ktorú pôjde Ďalej, má nápis „ďalej“. Na mobile, kde sa dlaždice nezmestia naraz, sa
  tá na plátne po každom Ďalej posunie tak, aby ju bolo vidieť celú nad lištou s Ďalej.
- **Medzihra**, predohra a iná sekcia bez slov je dlaždica „bez slov“: kto premieta, ju vidí, na plátne je vtedy len
  pozadie.
- **Klikátko** zapojené do počítača pri plátne (šípky, PageDown a PageUp, medzerník) posúva slajdy aj vtedy, keď
  plátno stratí spojenie so serverom. Po návrate spojenia ukazuje ovládač to isté miesto ako plátno.
- **Slajdy** piesne sa upravujú pri piesni (Texty, tlačidlo Slajdy, alebo Upraviť slajdy v ovládači): zápis so
  sekciami `[1]`, `[R]`, `[Medzihra]` a riadkom `Poradie: 1 R 2 R×2`. Po uložení ide premietanie podľa neho, aj na
  plátne, ktoré tú pieseň práve má v programe. Pieseň bez uloženého zápisu sa premieta z návrhu, ktorý vznikne z jej
  textu (slohy podľa čísel, refrén podľa ®, medzihra podľa „Medzihra:“). **Vrátiť návrh** ručný zápis zahodí, aj
  rozpísaný a neuložený, a pieseň sa znova premieta z návrhu.
- Vzhľad a obrazovky: pozadie čierne, obrázok alebo video (z adresy, alebo súbor nahratý z tabletu, najviac 200 MB),
  alebo živá kamera zapojená do počítača pri plátne; stmavenie pozadia a veľkosť písma. Každá obrazovka si klávesmi 1, 2 a 3 volí rozloženie: celé plátno, pás
  dole (cez kameru) a pohľad pre kapelu (sekcia, slová, čo ide ďalej, hodiny).
- **Do produkcie** (Vzhľad a obrazovky): jedna adresa `/platno/<kód>/vystup`, ktorú réžia vloží do vMixu (Web Browser)
  alebo OBS (Prehliadač). Ukazuje len slová, bez kódu a menu, na priehľadnom pozadí, takže ležia priamo na obraze
  réžie, a ide s plátnom: Ďalej v ovládači ju posunie. Volí sa pás dole (predvolený) alebo celá obrazovka a pozadie
  priehľadné, čierne (počítač do ATEM-u, luma key) alebo zelené (chroma key); voľba je v adrese. Náhľad vedľa
  adresy je ten istý výstup.
