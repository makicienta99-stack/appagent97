// Static checks over the console source (no network): guard first in every Function, no secrets/cookies/CORS,
// no innerHTML in the UI, prompts never in the public agent list.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const C = join(import.meta.dirname, '..');
const FN = join(C, 'netlify', 'functions');
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === 'node_modules' || n === '_generated' || n === 'dist') return [];
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const fnFiles = readdirSync(FN).filter((n) => n.endsWith('.mts'));

describe('every console Function', () => {
  it('there are nine', () => { expect(fnFiles.sort()).toEqual(['agent-chat.mts', 'agent-job-background.mts', 'agent-job-start.mts', 'agents.mts', 'file.mts', 'job-status.mts', 'proposal-approve.mts', 'proposal-reject.mts', 'proposals.mts']); });
  for (const f of fnFiles) {
    it(`${f}: requireSuperAdmin is the first statement of the handler`, () => {
      const src = readFileSync(join(FN, f), 'utf8');
      const body = src.slice(src.indexOf('export default async'));
      const first = body.split('\n').slice(1).find((l) => l.trim() && !l.trim().startsWith('//'));
      expect(first.trim()).toMatch(/^const gate = await requireSuperAdmin\(req, context(, \{ stateChanging: true \})?\);$/);
    });
  }
  it('POST Functions pass stateChanging (Origin check)', () => {
    for (const f of ['agent-chat.mts', 'agent-job-start.mts', 'proposal-approve.mts', 'proposal-reject.mts']) {
      expect(readFileSync(join(FN, f), 'utf8')).toContain('{ stateChanging: true }');
    }
  });
  it('only proposal-approve (via _lib/approve) writes to GitHub', () => {
    const writers = walk(FN).filter((p) => /commitAtomic\(/.test(readFileSync(p, 'utf8')) && !p.endsWith('github.mts'));
    expect(writers.map((p) => p.slice(FN.length + 1))).toEqual(['_lib/approve.mts']);
    expect(readFileSync(join(FN, '_lib', 'approve.mts'), 'utf8')).toMatch(/verifyTotp[\s\S]*reviewState[\s\S]*validateProposal[\s\S]*commitAtomic/);
  });
});

describe('no secrets, cookies or CORS anywhere in the console source', () => {
  // Files that legitimately NAME secret shapes in order to detect or forbid them.
  const detectors = [join('netlify', 'functions', '_lib', 'allowlist.mts'), join('scripts', 'build-web.mjs')];
  const files = walk(C).filter((p) => /\.(mts|mjs|js|html|json|toml)$/.test(p) && !p.includes(join('tests', 'helpers')) && !p.endsWith('.test.mjs')
    && !detectors.some((d) => p.endsWith(d)) && !p.includes(`${join('public', 'dist')}`));
  const bad = [/Set-Cookie/i, /Access-Control-Allow-/i, new RegExp(['SUPABASE', 'SECRET', 'KEY'].join('_')), new RegExp(`${['sb', 'secret'].join('_')}_`), /service_role/, new RegExp(`${['sk', 'ant'].join('-')}-`), new RegExp(`${['github', 'pat'].join('_')}_`)];
  for (const f of files) {
    it(`${f.slice(C.length + 1)}`, () => {
      const src = readFileSync(f, 'utf8');
      for (const re of bad) expect(src, String(re)).not.toMatch(re);
    });
  }
});

describe('browser code (CSP-safe, textContent only)', () => {
  const ui = walk(join(C, 'public', 'js')).filter((p) => p.endsWith('.js') && !p.endsWith('config.js'));
  it('has files', () => { expect(ui.length).toBeGreaterThan(5); });
  for (const f of ui) {
    it(`${f.slice(C.length + 1)}: no innerHTML/outerHTML/insertAdjacentHTML/eval/new Function/document.write`, () => {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|\beval\(|new Function\(|document\.write/);
      expect(src).not.toMatch(/ANTHROPIC|GITHUB_TOKEN|api\.anthropic\.com|api\.github\.com/);
    });
  }
  it('index.html has no inline script or style and loads the bundled entry', () => {
    const html = readFileSync(join(C, 'public', 'index.html'), 'utf8');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\sstyle=|<style|\son[a-z]+=/i);
    expect(html).toContain('src="/dist/console-app.js"');
  });
  it('no service worker or manifest in the console (Nico build contract)', () => {
    for (const n of ['sw.js', 'sw-manifest.js', 'manifest.webmanifest']) expect(existsSync(join(C, 'public', n))).toBe(false);
  });
});

describe('console strings (Wren en.json)', () => {
  const en = JSON.parse(readFileSync(join(C, 'public', 'i18n', 'en.json'), 'utf8'));
  const sources = [...walk(join(C, 'public', 'js')).filter((p) => p.endsWith('.js') && !p.endsWith('config.js')), join(C, 'public', 'index.html')];
  it('every literal console.* key used by the UI exists in en.json', () => {
    const used = new Set();
    for (const f of sources) for (const m of readFileSync(f, 'utf8').matchAll(/['"`](console\.[a-z0-9.]+[a-z0-9])['"`]/gi)) used.add(m[1]);
    expect(used.size).toBeGreaterThan(80);
    expect([...used].filter((k) => !(k in en))).toEqual([]);
  });
  it('no English fallback table is left in the UI code', () => {
    for (const f of sources) expect(readFileSync(f, 'utf8')).not.toMatch(/\bPENDING\b|\btp\(/);
  });
});

describe('generated agent files', () => {
  it('public list has 13 agents and no prompts; server list has prompts', () => {
    const pub = JSON.parse(readFileSync(join(FN, '_generated', 'agents.public.json'), 'utf8'));
    const srv = JSON.parse(readFileSync(join(FN, '_generated', 'agents.server.json'), 'utf8'));
    expect(pub.length).toBe(13);
    expect(JSON.stringify(pub)).not.toContain('systemPrompt');
    expect(srv.every((a) => a.systemPrompt.length > 500)).toBe(true);
    for (const a of pub) expect(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']).toContain(a.modelId);
  });
});
