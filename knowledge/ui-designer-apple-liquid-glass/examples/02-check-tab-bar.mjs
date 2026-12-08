// Proves example 02 in Chromium: glass only on the nav layer, 44px targets, selected state not
// color-only, and opaque fallbacks under Reduce Transparency and Increase Contrast.
// Runnable: `node 02-check-tab-bar.mjs` (needs `playwright`).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true });
await page.goto(new URL('./02-tab-bar.html', import.meta.url).href);
const style = (sel, prop) => page.$eval(sel, (el, p) => getComputedStyle(el)[p], prop);

assert.match(await style('nav.tabbar', 'backdropFilter'), /blur\(24px\)/, 'tab bar is glass');
assert.equal(await style('.card', 'backdropFilter'), 'none', 'content layer is not glass');
for (const box of await page.$$eval('nav.tabbar a', (as) => as.map((a) => a.getBoundingClientRect().toJSON()))) {
  assert.ok(box.width >= 44 && box.height >= 44, `target ${box.width}x${box.height}`);
}
assert.equal(await page.getAttribute('a[aria-current="page"]', 'href'), '#bookings');
assert.equal(await style('a[aria-current="page"]', 'fontWeight'), '700', 'selected state also bold, not color only');
assert.equal(await page.$$eval('nav.tabbar a', (as) => as.every((a) => a.textContent.trim().length > 0)), true, 'every tab labeled');

const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
assert.equal(await style('nav.tabbar', 'backdropFilter'), 'none', 'Reduce Transparency -> opaque');
assert.equal(await style('nav.tabbar', 'backgroundColor'), 'rgb(255, 255, 255)');
await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] });
assert.equal(await style('nav.tabbar', 'backdropFilter'), 'none', 'Increase Contrast -> opaque');
assert.equal(await style('nav.tabbar', 'borderTopWidth'), '2px');
await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
assert.equal(await style('body', 'backgroundColor'), 'rgb(28, 28, 30)', 'dark tokens apply');
await browser.close();
console.log('example 02: tab bar glass layer, targets, labels and accessibility fallbacks — passed');
