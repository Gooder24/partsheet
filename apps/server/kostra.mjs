// node apps/server/kostra.mjs [build]: after `pnpm build`, writes build/kostra.json, what the Rust server has to know of the
// built page: its files (with the etags and sizes adapter-node worked out), what each page's code is, the version.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const build = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', 'web', 'build'));
const text = (f) => fs.readFileSync(path.join(build, f), 'utf8');
const adapter = text('adapter-node.js');
const table = JSON.parse(JSON.parse(/export const assets = JSON\.parse\((".*?[^\\]")\);/.exec(adapter)[1]));
const mime = JSON.parse(/export const mime_types = (\{.*?\});/.exec(adapter)[1]);
const { manifest } = await import(pathToFileURL(path.join(build, 'server', 'manifest.js')));
const constant = (file, name) => JSON.parse(new RegExp(`export const ${name} = (.*);`).exec(text(`server/nodes/${file}`))?.[1] ?? '[]');
const nodes = manifest.nodes.map((_, i) => ({ imports: constant(`${i}.js`, 'imports'), stylesheets: constant(`${i}.js`, 'stylesheets') }));
// the global the page's start script hands its data through; its name comes from the version
const chunks = path.join(build, 'server', 'chunks');
const global = fs.readdirSync(chunks).filter((f) => f.endsWith('.js')).map((f) => /__sveltekit_[a-z0-9]{4,}/.exec(fs.readFileSync(path.join(chunks, f), 'utf8'))?.[0]).find(Boolean);
if (!global) throw new Error('kostra: no __sveltekit_ global in the build');
const { version } = JSON.parse(text('client/_app/version.json'));
const { start, app, imports, stylesheets } = manifest.client;
const routes = Object.fromEntries(manifest.routes.filter((r) => r.page).map((r) => [r.id, [...r.page.layouts, r.page.leaf]]));
fs.writeFileSync(path.join(build, 'kostra.json'), JSON.stringify({ version, global, start, app, imports, stylesheets, nodes, routes, files: table.entries, aliases: table.aliases, mime }));
console.log(`kostra: ${table.entries.length} files, ${nodes.length} nodes, version ${version}`);
