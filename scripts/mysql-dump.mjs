// Reads the INSERT statements of a mysqldump / phpMyAdmin export. Values come back as JS strings,
// numbers or null, exactly as MySQL would hand them out.
export function parseDump(src) {
  const tables = new Map();
  const re = /INSERT INTO `(\w+)` \(([^)]*)\) VALUES\s*\n?(.*?);\n/gs;
  for (const m of src.matchAll(re)) {
    const [, table, colList, body] = m;
    const cols = colList.split(',').map((c) => c.trim().replace(/`/g, ''));
    const rows = tables.get(table) ?? [];
    let i = 0;
    const n = body.length;
    while (i < n) {
      if (body[i] !== '(') { i++; continue; }
      i++;
      const vals = [];
      let cur = '', quoted = false, raw = true;
      while (i < n) {
        const ch = body[i];
        if (quoted) {
          if (ch === '\\') {
            const nx = body[i + 1];
            cur += { n: '\n', r: '\r', t: '\t', 0: '\0', Z: '\x1a' }[nx] ?? nx;
            i += 2; continue;
          }
          if (ch === "'") {
            if (body[i + 1] === "'") { cur += "'"; i += 2; continue; }
            quoted = false; i++; continue;
          }
          cur += ch; i++; continue;
        }
        if (ch === "'") { quoted = true; raw = false; cur = ''; i++; continue; } // drop the space before the quote
        if (ch === ',' || ch === ')') {
          const v = cur.trim();
          vals.push(raw ? (v === 'NULL' ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v) : cur);
          cur = ''; raw = true; i++;
          if (ch === ')') break;
          continue;
        }
        cur += ch; i++;
      }
      rows.push(Object.fromEntries(cols.map((c, k) => [c, vals[k]])));
    }
    tables.set(table, rows);
  }
  return tables;
}
