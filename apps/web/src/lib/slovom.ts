/** A number with its noun, as Slovak counts: 1 pieseň, 2 piesne, 5 piesní. */
export const sklon = (n: number, jedna: string, dve: string, pat: string) => `${n} ${n === 1 ? jedna : n >= 2 && n <= 4 ? dve : pat}`;
export const piesni = (n: number) => sklon(n, 'pieseň', 'piesne', 'piesní');

/** A day as people write it: 2026-12-07 is 7. 12. 2026. */
export const day = (d: string) => d.slice(0, 10).split('-').map(Number).reverse().join('. ');
