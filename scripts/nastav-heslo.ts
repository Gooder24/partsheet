// Gives an account of Dvorište a password kept here, so it signs in without spevnik.mustangy.sk
// (apps/web/src/lib/server/heslo.ts). The password comes on stdin and is never printed. Runs in Node 24 on hp:
//   node scripts/nastav-heslo.ts <parodie.sqlite> <username> < heslo.txt
//   node scripts/nastav-heslo.ts <db> <username> --novy "Meno" [--spravca] < heslo.txt   a new account
//   node scripts/nastav-heslo.ts <db> <username> --mustangy                               back to the old site's password
// The web reads the database live, so nothing has to restart.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../apps/web/src/lib/server/heslo.ts';

const [dbFile, username, ...rest] = process.argv.slice(2);
if (!dbFile || !username || !fs.existsSync(dbFile)) {
	console.error('použitie: node scripts/nastav-heslo.ts <parodie.sqlite> <meno účtu> [--novy "Meno" [--spravca] | --mustangy] < heslo');
	process.exit(2);
}
const flag = (name: string) => rest.includes(name);
const newName = flag('--novy') ? rest[rest.indexOf('--novy') + 1] : undefined;

const db = new DatabaseSync(dbFile);
db.exec('PRAGMA busy_timeout = 20000');
const exists = !!db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);

if (flag('--mustangy')) {
	if (!exists) throw new Error(`účet ${username} nie je`);
	db.prepare("UPDATE users SET password_hash = '' WHERE username = ?").run(username);
	console.log(`${username}: heslo sa znova overuje na spevnik.mustangy.sk`);
	process.exit(0);
}

// an account someone made themselves (lib/server/ucty.ts) has its password in ucty.json too, which the sync reads
const uctyFile = path.join(path.dirname(dbFile), 'ucty.json');
const ucty: { username: string; hash: string }[] = fs.existsSync(uctyFile) ? JSON.parse(fs.readFileSync(uctyFile, 'utf8')) : [];
const vlastny = ucty.find((u) => u.username === username);

const password = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (password.length < 8) throw new Error('heslo na stdin má menej ako 8 znakov');
if (!exists && !newName) throw new Error(`účet ${username} nie je; nový založí --novy "Meno"`);
if (exists && newName) throw new Error(`účet ${username} už je`);

if (newName) {
	db.prepare("INSERT INTO users (username, name, password_hash, group_id, created, is_admin) VALUES (?, ?, ?, 1, date('now'), ?)")
		.run(username, newName, hashPassword(password), flag('--spravca') ? 1 : 0);
	console.log(`${username}: nový účet${flag('--spravca') ? ' (správca)' : ''} s heslom len v Dvorišti`);
} else {
	const hash = hashPassword(password);
	db.prepare('UPDATE users SET password_hash = ? WHERE username = ?').run(hash, username);
	if (vlastny) {
		vlastny.hash = hash;
		fs.writeFileSync(uctyFile, JSON.stringify(ucty, null, 2) + '\n', { mode: 0o600 });
	}
	console.log(`${username}: heslo je len v Dvorišti, spevnik.mustangy.sk sa už nepýta`);
}
