// Repository-level contracts the e2e tests rely on: PWA manifest members and the 13-agent roster.
import { describe, it, expect } from 'vitest';
import { walk, read, readJson, exists, parseFrontmatter } from '../helpers/paths.mjs';

describe('public/manifest.webmanifest (docs/07 section 7, skill pwa)', () => {
  const m = exists('public/manifest.webmanifest') ? readJson('public/manifest.webmanifest') : null;
  it('exists and parses', () => expect(m).not.toBeNull());
  it('has the required members with the specified values', () => {
    expect(m).toMatchObject({ name: 'CleanConnect SF', short_name: 'CleanConnect', id: '/', start_url: '/?source=pwa',
      scope: '/', display: 'standalone', theme_color: '#0E7C86', lang: 'en-US' });
    expect(m.background_color).toMatch(/^#[0-9a-f]{3,8}$/i);
  });
  it('has 192 and 512 icons plus a maskable 512', () => {
    const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose ?? 'any'}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
  });
  it('every icon file exists', () => {
    for (const i of m.icons) expect(exists('public', i.src.replace(/^\//, '')), i.src).toBe(true);
  });
  it('has shortcuts for Find a cleaner and Bookings', () => {
    expect(m.shortcuts.length).toBeGreaterThanOrEqual(2);
    expect(m.shortcuts.map((s) => s.url).join(' ')).toMatch(/search/);
    expect(m.shortcuts.map((s) => s.url).join(' ')).toMatch(/bookings/);
  });
  it('apple-touch-icon 180 exists', () => {
    expect(walk('public/icons').some((f) => /180/.test(f))).toBe(true);
  });
});

describe('the agent roster the console must list (13 agents)', () => {
  const files = walk('.claude/agents', { filter: (f) => f.endsWith('.md') });
  it('has 13 agent files', () => expect(files.length).toBe(13));
  it.each(files)('%s has name, model, a "First: ..." personality and a knowledge folder', (f) => {
    const fm = parseFrontmatter(read(f));
    expect(fm.name).toBeTruthy();
    expect(['opus', 'sonnet', 'haiku']).toContain(fm.model);
    expect(fm.personality).toMatch(/^[A-Z][a-z]+:\s+\S/);
    expect(exists('knowledge', fm.name, 'docs'), `knowledge/${fm.name}/docs`).toBe(true);
    expect(exists('knowledge', fm.name, 'examples'), `knowledge/${fm.name}/examples`).toBe(true);
  });
});

describe('public/data/resources.json (docs/07 section 7)', () => {
  const data = exists('public/data/resources.json') ? readJson('public/data/resources.json') : null;
  it('exists as an array of { id, href, external, group }', () => {
    expect(Array.isArray(data)).toBe(true);
    for (const r of data) {
      expect(r).toMatchObject({ id: expect.any(String), href: expect.any(String), external: expect.any(Boolean) });
      expect(['docs', 'links']).toContain(r.group);
    }
  });
  it('each id has resources.<id>.title and .desc in EN and ES', async () => {
    const { EN, ES } = await import('../helpers/i18n.mjs');
    for (const r of data) for (const L of [EN, ES]) {
      expect(L[`resources.${r.id}.title`], r.id).toBeTruthy();
      expect(L[`resources.${r.id}.desc`], r.id).toBeTruthy();
    }
  });
  it('external links are https', () => {
    for (const r of data.filter((x) => x.external)) expect(r.href).toMatch(/^https:\/\//);
  });
});

describe('netlify.toml build gate order (D-008, Vera F36)', () => {
  // The tests run BETWEEN two build-web runs: the first creates what the tests need, the integrity check proves the tests
  // changed no tracked or untracked source file, and the second build-web regenerates the shipped files.
  const toml = read('netlify.toml');
  const command = /\[build\][\s\S]*?\n\s*command\s*=\s*'([^']+)'/.exec(toml)?.[1] ?? /\[build\][\s\S]*?\n\s*command\s*=\s*"([^"]+)"/.exec(toml)?.[1];
  it('has a [build] command', () => expect(command).toBeTruthy());
  it('runs build-web, then test:netlify, then the integrity checks, then build-web again, in that order', () => {
    const at = (needle, from = 0) => command.indexOf(needle, from);
    const first = at('node scripts/build-web.mjs');
    const gate = at('npm run test:netlify', first + 1);
    const diff = at('git diff --quiet HEAD', gate + 1);
    const status = at('git status --porcelain', diff + 1);
    const second = at('node scripts/build-web.mjs', status + 1);
    expect([first, gate, diff, status, second].every((n) => n >= 0), `order not found in: ${command}`).toBe(true);
    expect(first < gate && gate < diff && diff < status && status < second).toBe(true);
  });
  it('joins the steps with && so any failure stops the build', () => {
    expect(command).not.toMatch(/;|\|\|/);
    expect(command.split('&&').length).toBeGreaterThanOrEqual(5);
  });
  it('runs build-web exactly twice and the tests once', () => {
    expect(command.match(/node scripts\/build-web\.mjs/g)).toHaveLength(2);
    expect(command.match(/npm run test:netlify/g)).toHaveLength(1);
  });
  it('the integrity check exempts only the generated files', () => {
    for (const g of [':!public/dist', ':!public/js/config.js', ':!public/_headers', ':!public/sw-manifest.js']) expect(command).toContain(g);
  });
});
