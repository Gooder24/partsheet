// The app with no page in it. The service worker keeps it and answers with it at the address of any page it can make from
// the songbook in the phone: the app starts, sees the address and asks the worker for the data (src/service-worker).
// piesen and kniznica are the same for a song and a library: they name the code of that page, so the browser fetches it
// at once and not only after the app has started.
export const ssr = false;
