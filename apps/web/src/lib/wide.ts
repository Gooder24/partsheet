import { MediaQuery } from 'svelte/reactivity';

/** Whether the screen has room for the lists at the sides. A narrow one hides them (lib/ds/app.css, 900 px), so a phone
 *  does not build them either. The server cannot know, so its page has them. */
export const wide = new MediaQuery('min-width: 901px', true);
