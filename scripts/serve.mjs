// Serves wallpaper/ over HTTP on this machine only (issue #620). main.js and the files it imports
// are ES modules, and Chrome refuses a module script on a page opened from file://, so a plain
// browser needs the wallpaper served. Wallpaper Engine loads the folder itself and needs none of
// this. No dependency: node:http only.
//
//   node scripts/serve.mjs          # http://127.0.0.1:8080/ (the next free port if 8080 is taken)
//   node scripts/serve.mjs 9000     # another port
//
// Then open the address it prints, with a query string if you like: /?count=8&mode=teams
//
// The recorders and the benchmark start one of their own with serve(), and change the scripts'
// text as served with transform(name, text), never the files.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'wallpaper');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif' };

// Starts a server for root on 127.0.0.1 and resolves { url, port, close() }. port 0 takes any free
// one. transform(name, text) may change a .js file's text, name being its path under root with
// forward slashes ('main.js'); file(name) may give another file's path to serve in its place.
// unref lets the process end with the server still open, as the recorders' pages may never close.
export function serve({ root = ROOT, port = 0, transform = (name, text) => text, file = () => null, unref = false } = {}) {
  const server = http.createServer((req, res) => {
    // A malformed escape, or a NUL byte fs would throw on, is a bad request, never an uncaught
    // error that stops the server (#685)
    let name;
    try { name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html'; }
    catch { res.writeHead(400).end(); return; }
    if (name.includes('\0')) { res.writeHead(400).end(); return; }
    // Nothing outside the folder, and no folder listing. The name is checked before file() sees
    // it, so a hook that joins it to a folder of its own stays inside that folder too (#685)
    const rel = path.relative(root, path.join(root, name));
    if (rel.startsWith('..') || path.isAbsolute(rel) || req.method !== 'GET') { res.writeHead(404).end(); return; }
    const full = file(name) ?? path.join(root, name);
    fs.readFile(full, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      const ext = path.extname(full);
      const body = ext === '.js' ? transform(name, data.toString('utf8')) : data;
      res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      if (unref) server.unref();
      const p = server.address().port;
      resolve({ url: 'http://127.0.0.1:' + p + '/', port: p, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) });
    });
  });
}

async function main() {
  const asked = process.argv[2];
  if (asked !== undefined && !/^\d{1,5}$/.test(asked)) throw new Error('usage: node scripts/serve.mjs [port]');
  let s;
  for (let port = asked ? Number(asked) : 8080; !s; port++) {
    try { s = await serve({ port }); }
    catch (err) { if (err.code !== 'EADDRINUSE' || asked) throw err; }
  }
  console.log('Stickman Brawl at ' + s.url + ' (Ctrl+C to stop)');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
