/** The file with the Bible: a verse is a row, in its order. `odsek` is 1 where a paragraph or a strophe starts, `nadpis`
 *  the heading before it, and the lines of a poem are the lines of `text`. `preklad` has one row, what the translation is called. */
export const SCHEMA = `
CREATE TABLE preklad (meno TEXT NOT NULL);
CREATE TABLE vers (id INTEGER PRIMARY KEY, kniha INTEGER NOT NULL, kap INTEGER NOT NULL, vers INTEGER NOT NULL, pism TEXT NOT NULL, odsek INTEGER NOT NULL, nadpis TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX vers_miesto ON vers (kniha, kap, vers);
CREATE VIRTUAL TABLE vers_fts USING fts5(text, content='vers', content_rowid='id', tokenize="unicode61 remove_diacritics 2", prefix='3');
`;
