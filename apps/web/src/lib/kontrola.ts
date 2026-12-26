// What waits for a check of its words against the recording, the same on every site (lib/server/kontrola.ts has the queue).

/** Words taken down from a recording, not from a published text; anyone may put it on a song. */
export const TAG = 'overiť s nahrávkou';
/** The parodies' import was not sure of the words (dvoriste-f3 scripts/f3.ts). */
export const UNSURE = ['Veľa neistých slov', 'Neopravené modelom'];
/** The tags that say what is still to be done with a song. On a site of Christian songs the only ones a person sees: the
 *  rest is said by where the song fits (lib/program/typy.ts). */
export const PRACOVNE = [TAG, ...UNSURE];
/** How the import writes a word it is not sure of: [word?] */
export const DOUBT = '?]';

type Song = { public: boolean; needsReview: boolean; tags: { name: string }[]; content: string };
/** Whether a song's words have to be compared with its recording: tagged so, or „bez kontroly“ with words the import was
 *  not sure of. Any other song „bez kontroly“ opens as it is. */
export const waiting = (s: Song) =>
	s.tags.some((t) => t.name === TAG) || (s.public && s.needsReview && (s.content.includes(DOUBT) || s.tags.some((t) => UNSURE.includes(t.name))));
/** Whether somebody still has to look at a song („bez kontroly“), also one whose words the import was sure of. */
export const unchecked = (s: Song) => waiting(s) || (s.public && s.needsReview);
