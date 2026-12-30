// The IconOven icon of each part in lib/notes/parts.ts, as the chips above the notes show it.
import Singer from '~icons/iconoven/singer';
import Violin from '~icons/iconoven/violin';
import Flute from '~icons/iconoven/flute';
import Recorder from '~icons/iconoven/recorder-flute';
import Accordion from '~icons/iconoven/accordion';
import Guitar from '~icons/iconoven/guitar';
import Ukulele from '~icons/iconoven/ukulele';
import Harmonium from '~icons/iconoven/harmonium';
import Harmonica from '~icons/iconoven/harmonica';
import Clarinet from '~icons/iconoven/clarinet';
import Trumpet from '~icons/iconoven/trumpet';
import Saxophone from '~icons/iconoven/saxophone';
import Horn from '~icons/iconoven/french-horn';
import Cello from '~icons/iconoven/cello';
import type { PartId } from './parts.ts';

export const PART_ICONS = {
	spev: Singer, husle: Violin, flauta: Flute, zobcova: Recorder, akordeon: Accordion,
	gitara: Guitar, ukulele: Ukulele, heligonka: Harmonium, harmonika: Harmonica,
	klarinet: Clarinet, trubka: Trumpet, saxofon: Saxophone, roh: Horn, violoncelo: Cello
} satisfies Record<PartId, unknown>;
