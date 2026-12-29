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

describe('netlify.toml build gate order (D-008, Vera F36 round 2)', () => {
  // build-web -> tests -> diff of tracked files -> status of EVERYTHING (untracked and ignored, scope ".") -> clean install
  // (no lifecycle scripts) -> build-web again. Tests may not leave anything behind that the second build or install trusts.
  const toml = read('netlify.toml');
  const command = /\[build\][\s\S]*?\n\s*command\s*=\s*'([^']+)'/.exec(toml)?.[1] ?? /\[build\][\s\S]*?\n\s*command\s*=\s*"([^"]+)"/.exec(toml)?.[1];
  const status = /git status --porcelain([^)]*)\)/.exec(command ?? '')?.[1] ?? '';
  const exclusions = [...status.matchAll(/:!([^\s'")]+)/g)].map((m) => m[1]).sort();

  it('has a [build] command', () => expect(command).toBeTruthy());

  it('runs build-web, test:netlify, git diff, git status, npm ci --ignore-scripts, build-web, in that order', () => {
    const at = (needle, from = 0) => command.indexOf(needle, from);
    const first = at('node scripts/build-web.mjs');
    const gate = at('npm run test:netlify', first + 1);
    const diff = at('git diff --quiet HEAD', gate + 1);
    const st = at('git status --porcelain', diff + 1);
    const ci = at('npm ci --ignore-scripts', st + 1);
    const second = at('node scripts/build-web.mjs', ci + 1);
    expect([first, gate, diff, st, ci, second].every((n) => n >= 0), `order not found in: ${command}`).toBe(true);
    expect(first < gate && gate < diff && diff < st && st < ci && ci < second).toBe(true);
  });

  it('joins the steps with && only (no ;, ||, pipes or backgrounding)', () => {
    const outsideSubstitution = command.replace(/\$\([^)]*\)/g, '');
    expect(outsideSubstitution).not.toMatch(/;|\|\||\||(?<!&)&(?!&)/);
    expect(outsideSubstitution.split('&&').length).toBeGreaterThanOrEqual(6);
  });

  it('runs build-web exactly twice, the tests once, and npm ci once with --ignore-scripts', () => {
    expect(command.match(/node scripts\/build-web\.mjs/g)).toHaveLength(2);
    expect(command.match(/npm run test:netlify/g)).toHaveLength(1);
    expect(command.match(/npm ci\b/g)).toHaveLength(1);
    expect(command).toMatch(/npm ci --ignore-scripts/);
  });

  it('the status check covers untracked AND ignored files over the whole tree (scope ".")', () => {
    expect(status).toMatch(/--untracked-files=all/);
    expect(status).toMatch(/--ignored/);
    expect(status).toMatch(/--\s+\.(\s|$)/);
    expect(command).toMatch(/test -z "\$\(git status/); // must be empty
  });

  it('the only exclusions are node_modules and the four generated files', () => {
    expect(exclusions).toEqual(['node_modules', 'public/_headers', 'public/dist', 'public/js/config.js', 'public/sw-manifest.js'].sort());
  });

  it('.netlify (and anything else) is never excluded', () => {
    expect(status).not.toMatch(/\.netlify/);
    expect(command).not.toMatch(/:!\.netlify|--exclude/);
  });
});
