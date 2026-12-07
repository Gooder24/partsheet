// Types for the moved JS engine, so the app gets them without checking the JS itself.
export function detectUseInternationalNotation(content: string): boolean;
export function noteToSemitone(letter: string, accidental: string | undefined, useInternational: boolean): number | null;
export function semitoneToNote(semitone: number, useInternational: boolean): string;
export function transposeChordToken(token: string, steps: number, useInternational: boolean): string;
export function transposeChordLine(line: string, steps: number, useInternational: boolean): string;
export function transposeContent(content: string, steps: number): string;
export function isChordLine(line: string): boolean;
export function isMarkLine(line: string): boolean;
export function normalizeContent(content: string | null | undefined): string;
export function isRoleLine(line: string, prev?: string): boolean;
export function lyricsOf(content: string | null | undefined): string;
