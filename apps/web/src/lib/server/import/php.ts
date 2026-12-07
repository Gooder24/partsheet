// PHP's trim() family strips only " \t\n\r\0\x0B"; String.prototype.trim() strips every Unicode space, NBSP
// included. The import keeps PHP's behaviour so a song comes out as it did on the old site.
const CHARS = ' \\t\\n\\r\\0\\x0B';
const LEFT = new RegExp(`^[${CHARS}]+`);
const RIGHT = new RegExp(`[${CHARS}]+$`);

export const ltrim = (s: string) => s.replace(LEFT, '');
export const rtrim = (s: string) => s.replace(RIGHT, '');
export const trim = (s: string) => rtrim(ltrim(s));
/** Length in UTF-8 bytes, as PHP's strlen() counts. */
export const strlen = (s: string) => Buffer.byteLength(s);
