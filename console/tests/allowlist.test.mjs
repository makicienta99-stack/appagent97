// Pure unit tests: proposal validation (D-005, D-012, D-018, D-019) and D-018 flagging. No network.
import { describe, it, expect } from 'vitest';
import { validateProposal, checkPath, isDeniedPath, flagsFor, needsRoleSqlVerdict } from '../netlify/functions/_lib/allowlist.mts';

const one = (path, content = 'x\n', action = 'update') => validateProposal({ summary: 'test', files: [{ path, action, content }] });

describe('deny-list (D-005 / D-012 / D-019)', () => {
  const denied = [
    '.claude/agents/orchestrator.md', '.claude/skills/x/SKILL.md', '.github/workflows/ci.yml', '.env', 'public/.well-known/x.json',
    'console/public/index.html', 'console/netlify/functions/agents.mts', 'Console/x.md',
    'netlify/functions/foo.mts', 'netlify.toml', 'scripts/build.mjs', 'package.json', 'package-lock.json', 'public/package.json',
    'public/sw.js', 'public/_headers', 'public/_redirects', 'public/console.html', 'public/js/console.js', 'public/js/console-app.js',
    'public/css/console.css', 'public/dist/app.js', 'public/js/config.js', 'public/sw-manifest.js',
    'supabase/tests/profiles_rls.test.sql', 'supabase/tests/roles_x.test.sql', 'supabase/tests/sub/profiles_more.test.sql',
    'supabase/config.toml', 'README.md', 'knowledge/x/docs/a.md',
  ];
  for (const p of denied) it(`rejects ${p}`, () => { expect(one(p).ok).toBe(false); });

  const tricks = ['public/../netlify.toml', './public/a.js', '/public/a.js', 'public//a.js', 'public\\a.js', 'public/%2e%2e/x.js', 'public/a.js\u0000', 'public/a b.js', 'public/a.exe', 'public/a.png'];
  for (const p of tricks) it(`rejects tricky path ${JSON.stringify(p)}`, () => { expect(checkPath(p)).toBeTruthy(); });

  it('deny wins over allow (public/ prefix but denied file)', () => { expect(isDeniedPath('public/sw.js')).toBe(true); });
});

describe('allow-list', () => {
  const allowed = ['public/index.html', 'public/js/pages/book.js', 'public/css/app.css', 'public/i18n/es.json', 'docs/decisions.md',
    'supabase/migrations/20261210_bookings.sql', 'supabase/tests/bookings_rls.test.sql', 'tests/unit/price.test.mjs', 'public/img/logo.svg'];
  for (const p of allowed) it(`accepts ${p}`, () => { expect(one(p).ok).toBe(true); });
});

describe('content rules', () => {
  it('rejects secrets in content and summary', () => {
    expect(one('docs/a.md', `key ${['sk', 'ant', 'api03'].join('-')}-AAAAAAAAAAAAAAAAAAAA`).ok).toBe(false);
    expect(one('docs/a.md', `${['github', 'pat'].join('_')}_11AAAAAAAAAAAAAAAAAAAAAAAAAA`).ok).toBe(false);
    expect(one('docs/a.md', `${['sb', 'secret'].join('_')}_abcdefghijkl`).ok).toBe(false);
    expect(one('docs/a.md', '-----BEGIN PRIVATE KEY-----\nabc').ok).toBe(false);
    expect(validateProposal({ summary: `use ${['sk', 'live'].join('_')}_abcdefghijklmnop`, files: [{ path: 'docs/a.md', action: 'update', content: 'x' }] }).ok).toBe(false);
  });
  it('rejects unknown keys, bad actions, non-empty delete, duplicates (case-insensitive), NUL, too many files, too large', () => {
    expect(validateProposal({ summary: 's', files: [], extra: 1 }).ok).toBe(false);
    expect(validateProposal({ summary: 's', files: [{ path: 'docs/a.md', action: 'rename', content: '' }] }).ok).toBe(false);
    expect(validateProposal({ summary: 's', files: [{ path: 'docs/a.md', action: 'delete', content: 'x' }] }).ok).toBe(false);
    expect(validateProposal({ summary: 's', files: [{ path: 'docs/a.md', action: 'update', content: 'a' }, { path: 'docs/A.md', action: 'update', content: 'b' }] }).ok).toBe(false);
    expect(one('docs/a.md', 'a\u0000b').ok).toBe(false);
    expect(validateProposal({ summary: 's', files: Array.from({ length: 11 }, (_, i) => ({ path: `docs/f${i}.md`, action: 'create', content: 'x' })) }).ok).toBe(false);
    expect(one('docs/a.md', 'x'.repeat(100 * 1024 + 1)).ok).toBe(false);
    expect(validateProposal({ summary: 's', files: [0, 1, 2].map((i) => ({ path: `docs/f${i}.md`, action: 'create', content: 'x'.repeat(90 * 1024) })) }).ok).toBe(false);
    expect(validateProposal({ summary: ' ', files: [{ path: 'docs/a.md', action: 'update', content: 'x' }] }).ok).toBe(false);
  });
  it('accepts a delete with empty content', () => {
    expect(validateProposal({ summary: 's', files: [{ path: 'docs/a.md', action: 'delete', content: '' }] }).ok).toBe(true);
  });
});

describe('D-018 role-SQL flagging', () => {
  const flagged = [
    'alter table public.profiles add column x int;', 'grant select on bookings to anon;', 'revoke all on x from public;',
    'create policy p on bookings for select using (true);', 'alter table x enable row level security;',
    'create function f() returns void language sql security definer as $$ $$;', "update auth.users set x = 1;", 'alter default privileges grant all on tables to anon;',
    "select role from x;",
  ];
  for (const sql of flagged) {
    it(`flags: ${sql}`, () => {
      const v = one('supabase/migrations/20261210_x.sql', `-- m\n${sql}\n`);
      expect(v.ok).toBe(true);
      expect(v.flags.sql.length).toBe(1);
      expect(v.flags.sql[0].line).toBe(2);
      expect(needsRoleSqlVerdict(v.flags)).toBe(true);
    });
  }
  it('plain DDL is not flagged', () => {
    const v = one('supabase/migrations/20261210_x.sql', 'create table bookings (id uuid primary key);\n');
    expect(v.flags.sql.length).toBe(0);
    expect(needsRoleSqlVerdict(v.flags)).toBe(false);
  });
  it('deleting a SQL file needs a verdict too', () => {
    const f = flagsFor([{ path: 'supabase/tests/bookings_rls.test.sql', action: 'delete', content: '' }]);
    expect(f.sqlDeleted).toEqual(['supabase/tests/bookings_rls.test.sql']);
    expect(needsRoleSqlVerdict(f)).toBe(true);
  });
  it('lists external origins and script src in web files', () => {
    const f = flagsFor([{ path: 'public/a.html', action: 'create', content: '<script src="https://cdn.evil.example/x.js"></script>' }]);
    expect(f.externalOrigins).toEqual(['https://cdn.evil.example']);
    expect(f.scriptSrc).toEqual(['public/a.html']);
  });
});
