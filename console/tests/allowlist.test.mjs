// Pure unit tests: proposal validation (D-005, D-012, D-018, D-019) and D-018 flagging. No network.
import { describe, it, expect } from 'vitest';
import { validateProposal, checkPath, isDeniedPath, flagsFor, needsRoleSqlVerdict, needsSecurityVerdict } from '../netlify/functions/_lib/allowlist.mts';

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
    'tests/unit/guard.test.mjs', 'tests/helpers/stubs.mjs', 'Tests/Unit/x.test.mjs', 'tests/other/x.mjs', 'tests/x.test.mjs',
  ];
  for (const p of denied) it(`rejects ${p}`, () => { expect(one(p).ok).toBe(false); });

  const tricks = ['public/../netlify.toml', './public/a.js', '/public/a.js', 'public//a.js', 'public\\a.js', 'public/%2e%2e/x.js', 'public/a.js\u0000', 'public/a b.js', 'public/a.exe', 'public/a.png'];
  for (const p of tricks) it(`rejects tricky path ${JSON.stringify(p)}`, () => { expect(checkPath(p)).toBeTruthy(); });

  it('deny wins over allow (public/ prefix but denied file)', () => { expect(isDeniedPath('public/sw.js')).toBe(true); });
});

describe('allow-list', () => {
  const allowed = ['public/index.html', 'public/js/pages/book.js', 'public/css/app.css', 'public/i18n/es.json', 'docs/decisions.md',
    'supabase/migrations/20261210_bookings.sql', 'supabase/tests/bookings_rls.test.sql', 'tests/e2e/book.spec.mjs', 'public/img/logo.svg'];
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
  it('F38: plain DDL has no keyword flag, but EVERY migration still needs the security verdict', () => {
    const v = one('supabase/migrations/20261210_x.sql', 'create table bookings (id uuid primary key);\n');
    expect(v.flags.sql.length).toBe(0);
    expect(v.flags.migrations).toEqual(['supabase/migrations/20261210_x.sql']);
    expect(needsRoleSqlVerdict(v.flags)).toBe(true);
  });
  it('F38: dynamic SQL that dodges the keywords is still caught (as a migration)', () => {
    const v = one('supabase/migrations/20261210_y.sql', "do $$ begin execute 'gr' || 'ant all on t to anon'; end $$;\n");
    expect(v.flags.sql.length).toBe(0);
    expect(needsSecurityVerdict(v.flags)).toBe(true);
  });
  it('a non-role pgTAP test outside migrations needs no verdict', () => {
    const v = one('supabase/tests/bookings_rls.test.sql', 'select plan(1);\n');
    expect(needsSecurityVerdict(v.flags)).toBe(false);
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

describe('F36: server/Node API use in public JavaScript', () => {
  const flagged = ["import fs from 'node:fs';", "const cp = require('child_process');", "const x = require ('y');", 'if (process.env.X) {}',
    'fs.writeFileSync(p, d);', "globalThis['ev' + 'al'](s);", 'globalThis [k]();', 'await import(name);', 'await import(`./${n}.js`);', "await import('./a' + n + '.js');"];
  for (const line of flagged) {
    it(`flags: ${line}`, () => {
      const v = one('public/js/pages/x.js', `// ok\n${line}\n`, 'create');
      expect(v.ok).toBe(true);
      expect(v.flags.serverApi).toEqual([{ path: 'public/js/pages/x.js', line: 2, text: line }]);
      expect(needsSecurityVerdict(v.flags)).toBe(true);
    });
  }
  it('plain browser code and literal dynamic imports are not flagged', () => {
    const v = one('public/js/pages/x.mjs', "const m = await import('./a.js');\nconst n = await import(\"../lib/b.js\");\ndocument.title = 'x';\n", 'create');
    expect(v.flags.serverApi).toEqual([]);
    expect(needsSecurityVerdict(v.flags)).toBe(false);
  });
  it('only public/**.js and .mjs are scanned (docs that mention require( are fine)', () => {
    expect(one('docs/a.md', "use require('x') in Node").flags.serverApi).toEqual([]);
    expect(one('public/a.html', '<p>process.env</p>').flags.serverApi).toEqual([]);
    expect(one('tests/e2e/a.spec.mjs', "import fs from 'node:fs';").flags.serverApi).toEqual([]);
  });
});

describe('F48: evasions of the server-API flag', () => {
  const lineFlag = (line) => one('public/js/pages/x.js', `// ok\n${line}\n`, 'create').flags.serverApi;
  const flagged = [
    "[].constructor.constructor('return process')().getBuiltinModule('fs');", // Vera's payload
    "[].constructor.constructor('return pro' + 'cess')();",
    'const C = [].constructor;', 'const F = C.constructor;', 'const { constructor: K } = [];', "x['constructor']('s');", 'x[ "constructor" ]',
    'el.constructor.name', // decided: flagged (rare in app code; any constructor access can reach Function)
    'if (typeof process !== "undefined") {}', 'const p = process;', 'const b = Buffer.from(s);', 'mod.getBuiltinModule("fs");',
    'const u = import.meta.url;', '(0, eval)(s);', 'const F = Function;', 'new Function("a", "return a");', 'Function.prototype.call',
    'const g = globalThis;', 'global.x = 1;', 'Error.prepareStackTrace = f;',
  ];
  for (const line of flagged) it(`flags: ${line}`, () => { expect(lineFlag(line)).toEqual([{ path: 'public/js/pages/x.js', line: 2, text: line }]); });

  const ordinary = [
    '  constructor(props) {', 'constructor() {}', '  constructor(a, b) { super(a); }'.replace(' super(a); ', ''),
    '// every Function returns JSON', '// the global nav bar', "const r = await supabase.from('bookings').select('id');",
    "const list = Array.from(nodes);", "import { createClient } from '@supabase/supabase-js';", "import { t } from '../lib/i18n.js';",
    "export { a } from './a.js';", "import './side-effect.js';", "const m = await import('./lazy.js');",
  ];
  for (const line of ordinary) it(`ordinary code is not flagged: ${line}`, () => { expect(lineFlag(line)).toEqual([]); });

  const imports = [
    "import fs from 'fs';", "import 'child_process';", "import { x } from 'os';", "export * from 'fs';",
    "import x from 'data:text/javascript;base64,AAAA';", "import x from 'https://evil.example/x.js';", "import x from '//evil.example/x.js';",
    "import x from 'file:///etc/x.js';", "import x from '/node_modules/cross-spawn/index.js';", "import x from '/js/a.js';",
    "import x from '../../../node_modules/x/index.js';", "import x from './node_modules/x.js';", "import x from '../../../scripts/build-web.mjs';",
    "import x from '../../../tests/helpers/fakes.mjs';", "import x from '#internal';", "import x from './a.js?raw';", "import x from './a%2e.js';",
    "const m = await import('fs');", 'import fs from /* hidden */ "fs";', "import fs from'fs';", 'import x from `fs`;',
  ];
  for (const line of imports) it(`flags import specifier: ${line}`, () => {
    const f = lineFlag(line);
    expect(f.length).toBe(1);
    expect(f[0].line).toBe(2);
  });

  it('multi-line imports and a line ending in "." before the import are still caught (line of the keyword)', () => {
    const multi = one('public/js/a.js', "import {\n  readFileSync,\n} from\n  'fs';\n", 'create').flags.serverApi;
    expect(multi.map((x) => x.line)).toEqual([3]);
    const dot = one('public/js/a.js', "// done.\nimport 'fs';\nconst n = 1.\nimport 'os';\n", 'create').flags.serverApi;
    expect(dot.map((x) => x.line)).toEqual([2, 4]);
  });

  it('a line hit by both checks is listed once; the list is capped', () => {
    expect(one('public/js/a.js', "import fs from 'node:fs';\n", 'create').flags.serverApi.length).toBe(1);
    const many = Array.from({ length: 400 }, (_, i) => `import a${i} from 'fs';`).join('\n');
    expect(one('public/js/a.js', many, 'create').flags.serverApi.length).toBe(200);
  });

  it('every flagged JS proposal needs the explicit security verdict', () => {
    expect(needsSecurityVerdict(one('public/js/a.js', "import fs from 'fs';\n", 'create').flags)).toBe(true);
    expect(needsSecurityVerdict(one('public/js/a.js', "import { t } from './i18n.js';\n", 'create').flags)).toBe(false);
  });
});

