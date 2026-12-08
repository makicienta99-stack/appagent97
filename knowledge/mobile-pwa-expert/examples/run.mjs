// Proves examples 01-03 in headless Chromium: manifest meets MDN's install criteria, the service
// worker activates and controls the page, and the app shell loads while offline.
// Run from this folder: `node run.mjs` (needs the `playwright` package; Chromium only).
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pwa-'));
await fs.cp(new URL('./public', import.meta.url).pathname, root, { recursive: true });
await fs.mkdir(path.join(root, 'icons'));

const browser = await chromium.launch();
// Generate real PNG icons of the declared sizes (placeholders, not committed).
const iconPage = await browser.newPage();
for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['icon-512-maskable.png', 512], ['apple-touch-icon-180.png', 180]]) {
  await iconPage.setViewportSize({ width: size, height: size });
  await iconPage.setContent(`<body style="margin:0;background:#0A84FF;display:grid;place-items:center;height:100vh;color:#fff;font:700 ${size / 3}px system-ui">CC</body>`);
  await iconPage.screenshot({ path: path.join(root, 'icons', file) });
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const file = path.join(root, p === '/' ? 'index.html' : p);
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': p === '/sw.js' ? 'no-cache' : 'max-age=0' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;   // loopback counts as secure for install

// 01: manifest checks (MDN Chromium criteria)
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.webmanifest'), 'utf8'));
assert.ok(manifest.name || manifest.short_name);
assert.ok(manifest.icons.some((i) => i.sizes === '192x192') && manifest.icons.some((i) => i.sizes === '512x512'));
assert.ok(manifest.start_url && (manifest.display || manifest.display_override));
assert.notEqual(manifest.prefer_related_applications, true);

const context = await browser.newContext();
const page = await context.newPage();
await page.goto(base);
const linked = await page.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href'));
assert.equal(linked, '/manifest.webmanifest');
for (const i of manifest.icons) assert.equal((await page.request.get(base + i.src)).status(), 200, i.src);

// 02: service worker activates and controls the page (Playwright docs' activation wait)
await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r));
  return reg.active.state;
});
assert.equal(context.serviceWorkers().length, 1);
const cached = await page.evaluate(async () => (await (await caches.open('cc-shell-v1')).keys()).map((r) => new URL(r.url).pathname).sort());
assert.deepEqual(cached, ['/', '/app.js', '/index.html', '/manifest.webmanifest', '/offline.html']);

// Offline: navigation is served from the cache
await context.setOffline(true);
await page.reload();
assert.equal(await page.textContent('h1'), 'CleanConnect');
await context.setOffline(false);

// 03: install UI — Chromium in automation does not fire beforeinstallprompt, so simulate it.
await page.evaluate(() => {
  const e = new Event('beforeinstallprompt');
  e.prompt = () => { window.__prompted = true; };
  e.userChoice = Promise.resolve({ outcome: 'dismissed' });
  window.dispatchEvent(e);
});
assert.equal(await page.isVisible('#install'), true);
await page.click('#install');
assert.equal(await page.evaluate(() => window.__prompted), true);
await page.waitForFunction(() => Number(localStorage.getItem('cc-install-dismissed-until')) > Date.now());
assert.equal(await page.isVisible('#install'), false);
assert.equal(await page.isVisible('#ios-hint'), false, 'no iOS hint on Chromium');

// iOS hint shows for an iPhone user agent in the browser
const ios = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', serviceWorkers: 'block' });
const iosPage = await ios.newPage();
await iosPage.goto(base);
assert.equal(await iosPage.isVisible('#ios-hint'), true);

await browser.close(); server.close(); await fs.rm(root, { recursive: true });
console.log('mobile-pwa examples: manifest, service worker, offline shell and install prompts — passed');
