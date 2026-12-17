export interface RomcalDen { id: string; n: string; r: string; c: string[]; s: string[]; y: string; opt: boolean }

/** The celebration of the day; the optional ones stay as its other names. */
export const hlavne = (l: RomcalDen[]) => l.find((x) => !x.opt) ?? l[0];

/** The days whose readings and bishops' name are read from lc.kbs.sk; an ordinary weekday only links there. */
export const sHodnostou = (m: RomcalDen) =>
	['SUNDAY', 'SOLEMNITY', 'FEAST'].includes(m.r) || /ash_wednesday|holy_thursday|friday_of_the_passion|holy_saturday|advent_december_24|gorazd|faithful_departed/.test(m.id);
