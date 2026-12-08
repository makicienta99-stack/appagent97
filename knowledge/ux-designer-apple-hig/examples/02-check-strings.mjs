// Example 02 check: EN/ES string files have the same keys and placeholders, buttons start with a verb,
// errors say how to fix, no banned words, and sentence case. Runnable: `node 02-check-strings.mjs`
import fs from 'node:fs';
import assert from 'node:assert/strict';

const load = (l) => JSON.parse(fs.readFileSync(new URL(`./strings/${l}.json`, import.meta.url), 'utf8'));
const en = load('en'), es = load('es');
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort(), 'same keys in EN and ES');
for (const k of Object.keys(en)) {
  assert.equal(ph(es[k]), ph(en[k]), `placeholders match for ${k}`);
  assert.notEqual(es[k], en[k] === 'Total' ? null : en[k], `${k} is translated`);
}
const BANNED = /\b(oops|uh-oh|maid|click here|error code)\b/i;
for (const [k, v] of Object.entries(en)) assert.ok(!BANNED.test(v), `banned wording in ${k}`);
const VERBS = /^(Book|Keep|Discard|Add|Try|Save|Cancel|Send|Pay|Reschedule)\b/;
for (const k of Object.keys(en).filter((k) => /\.(cta|keep|confirm)(\.|$)/.test(k))) assert.match(en[k], VERBS, `button ${k} starts with a verb`);
for (const k of Object.keys(en).filter((k) => k.includes('.error.'))) assert.match(en[k], /\b(Choose|Try|Enter|Check|contact)\b/i, `error ${k} says how to fix it`);
for (const [k, v] of Object.entries(en)) assert.ok(!/^[A-Z][a-z]+ [A-Z][a-z]+/.test(v) || /^Book for/.test(v), `sentence case: ${k}`);
const growth = Object.keys(en).map((k) => es[k].length / en[k].length);
console.log(`ES is on average ${Math.round((growth.reduce((a, b) => a + b) / growth.length - 1) * 100)}% longer than EN — design for it`);
console.log('example 02: EN/ES parity, placeholders, verbs, fixable errors, sentence case — passed');
