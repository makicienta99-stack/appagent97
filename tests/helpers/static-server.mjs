// Tiny static server that stands in for `netlify dev` when E2E_BASE_URL is not set.
// Usage: node tests/helpers/static-server.mjs <dir> <port> [spa]
// It mimics Netlify: pretty URLs (/x -> x.html), the 200 rewrites from docs/07 section 3, /404.html for misses,
// and `Cache-Control: no-cache` on /sw.js. `spa` serves /index.html for /agents/* and /proposals/* (console).
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', process.argv[2] ?? 'public');
const port = Number(process.argv[3] ?? 4173);
const spa = process.argv[4] === 'spa';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain' };
const REWRITES = [[/^\/cleaners\/[^/]+$/, '/cleaner.html'], [/^\/book\/[^/]+$/, '/book.html'],
  [/^\/bookings\/[^/]+$/, '/booking.html'], [/^\/jobs\/[^/]+$/, '/job.html']];

async function tryFile(p) {
  try { const s = await fs.stat(p); return s.isFile() ? await fs.readFile(p) : null; } catch { return null; }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  if (rel.includes('..')) { res.writeHead(400); return res.end(); }
  const candidates = [rel === '/' ? '/index.html' : rel, `${rel}.html`, `${rel}/index.html`];
  for (const [re, to] of REWRITES) if (re.test(rel)) candidates.unshift(to);
  if (spa && /^\/(agents|proposals)(\/|$)/.test(rel)) candidates.push('/index.html');
  let body = null, file = null;
  for (const c of candidates) { body = await tryFile(path.join(root, c)); if (body) { file = c; break; } }
  const headers = { 'content-type': TYPES[path.extname(file ?? '')] ?? 'application/octet-stream' };
  if (rel === '/sw.js') headers['cache-control'] = 'no-cache';
  if (!body) {
    body = await tryFile(path.join(root, '404.html'));
    res.writeHead(404, { 'content-type': TYPES['.html'] });
    return res.end(body ?? 'Not found');
  }
  res.writeHead(200, headers);
  res.end(body);
}).listen(port, '127.0.0.1', () => console.log(`static ${root} on http://127.0.0.1:${port}`));
