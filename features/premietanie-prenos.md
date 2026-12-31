# Prenos posunov premietania

V kostole býva slabý signál: každé stlačenie **Ďalej**, **Späť**, ťuknutie na dlaždicu či pieseň a **Skryť / Ukázať
slová** posiela cez WebSocket jediný bajt (absolútne miesto v programe alebo skrytie slov) oboma smermi — z ovládača na
server aj zo servera na plátno, ovládač a stránku pre hudobníkov — bez ďalšieho HTTP dopytu.

- Po pripojení a načítaní programu má každý posun náklad najviac 1 bajt tam aj späť a nevzniká pri ňom žiadna HTTP
  požiadavka.
- Plátno, ovládač aj stránka pre hudobníkov (adresa, ktorá len číta) ukazujú po každom posune ten istý slajd.
- Viac rýchlych stlačení bez signálu sa po návrate spojenia odošle ako jedno posledné miesto, nie ako rad všetkých
  medzikrokov.
- Pomalá odpoveď spojenie nezruší: stlačenia idú hneď za sebou tým istým spojením a na plátne ostane posledné.
- Keď spojenie potichu zomrie (stránka sa tvári pripojená, ale nič nechodí), plátno aj ovládač to do minúty samy zistia,
  pripoja sa znova a dobehnú posledný slajd.
- Ak sieť zablokuje WebSocket, stránky samy prejdú na pôvodný prenos (EventSource + POST) a premietanie ide ďalej.
