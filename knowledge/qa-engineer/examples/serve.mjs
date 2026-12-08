// Tiny static server for the example site (stands in for `netlify dev`).
import http from 'node:http'; import fs from 'node:fs/promises'; import path from 'node:path';
const root = new URL('./site/', import.meta.url).pathname;
http.createServer(async (req, res) => {
  const p = path.join(root, path.normalize(new URL(req.url, 'http://x').pathname).replace(/^(\.\.[/\\])+/, ''));
  try { res.writeHead(200, { 'content-type': p.endsWith('.html') ? 'text/html' : 'text/plain' }); res.end(await fs.readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(4173, '127.0.0.1');
