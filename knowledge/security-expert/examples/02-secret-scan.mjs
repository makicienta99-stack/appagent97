// Example 02: a small secret scanner for review — run it on a proposal or the repo before approval.
// Usage: `node 02-secret-scan.mjs <dir>`; with no argument it runs its self-test.
import fs from 'node:fs';
import path from 'node:path';

export const RULES = [
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{16,}/],
  ['Supabase legacy service_role JWT', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{22,}/],
  ['GitHub classic token', /\bghp_[A-Za-z0-9]{36}\b/],
  ['Stripe secret key', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/],
  ['Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{16,}/],
  ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const SKIP = new Set(['node_modules', '.git', 'dist']);

export function scanText(text, file = '<text>') {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const [name, re] of RULES) if (re.test(line)) hits.push({ file, line: i + 1, rule: name });
  });
  return hits;
}
export function scanDir(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...scanDir(p));
    else if (fs.statSync(p).size < 1_000_000) out.push(...scanText(fs.readFileSync(p, 'utf8'), p));
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2]) {
    const hits = scanDir(process.argv[2]);
    for (const h of hits) console.log(`${h.file}:${h.line}  ${h.rule}`);   // never print the matched value
    process.exit(hits.length ? 1 : 0);
  }
  const assert = (await import('node:assert/strict')).default;
  const fake = (p, n) => p + 'x'.repeat(n);    // build fakes at runtime so this file never contains one
  assert.equal(scanText(`const k = "${fake('sb_secret_', 24)}"`)[0].rule, 'Supabase secret key');
  assert.equal(scanText(`ANTHROPIC_API_KEY=${fake('sk-ant-api03-', 30)}`)[0].rule, 'Anthropic API key');
  assert.equal(scanText(`token: ${fake('github_pat_', 40)}`)[0].rule, 'GitHub fine-grained token');
  assert.equal(scanText(fake('sk_live_', 24))[0].rule, 'Stripe secret key');
  assert.deepEqual(scanText('const url = "https://abc.supabase.co"; const pk = "sb_publishable_abc123";'), [], 'publishable key is allowed');
  console.log('example 02: secret patterns detected, publishable key allowed — passed');
}
