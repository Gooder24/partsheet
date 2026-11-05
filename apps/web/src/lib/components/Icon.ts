// The icons the app uses, all from IconOven (MIT) through unplugin-icons; YouTube from Simple Icons.
import Guitar from '~icons/iconoven/guitar';
import Accordion from '~icons/iconoven/accordion';
import Violin from '~icons/iconoven/violin';
import Ukulele from '~icons/iconoven/ukulele';
import Banjo from '~icons/iconoven/banjo';
import Saxophone from '~icons/iconoven/saxophone';
import Maracas from '~icons/iconoven/maracas';
import Kazoo from '~icons/iconoven/kazoo';
import Tambourine from '~icons/iconoven/tambourine';

// database name to Slovak label and icon, primary instruments first
export const INSTRUMENTS = {
	Guitar: ['gitara', Guitar], Accordion: ['akordeón', Accordion], Violin: ['husle', Violin], Ukulele: ['ukulele', Ukulele],
	Banjo: ['banjo', Banjo], Saxophone: ['saxofón', Saxophone], Shaker: ['shaker', Maracas], Kazoo: ['kazoo', Kazoo], Tambourine: ['tamburína', Tambourine]
} as const;
export type InstrumentName = keyof typeof INSTRUMENTS;
