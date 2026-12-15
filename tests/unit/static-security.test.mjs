// Static security checks over what ships to the browser and to Functions (D-014, D-016, D-019, CSP).
import { describe, it, expect } from 'vitest';
import { walk, read, exists } from '../helpers/paths.mjs';

// Prefixes are assembled at runtime so this file never contains a secret-looking literal itself.
const p = (...parts) => parts.join('');
const SECRET_PATTERNS = {
  'Supabase secret key': new RegExp(p('sb', '_secret', '_[A-Za-z0-9_-]{16,}')),
  'Anthropic key': new RegExp(p('sk', '-ant', '-[A-Za-z0-9_-]{8,}')),
  'GitHub fine-grained token': new RegExp(p('github', '_pat', '_[A-Za-z0-9_]{10,}')),
  'GitHub classic token': new RegExp(p('gh', '[pousr]', '_[A-Za-z0-9]{30,}')),
  'Stripe live/test secret': new RegExp(p('sk', '_(live|test)', '_[A-Za-z0-9]{10,}')),
  'Stripe webhook secret': new RegExp(p('wh', 'sec', '_[A-Za-z0-9]{10,}')),
  'private key block': new RegExp(p('-----BEGIN ', '[A-Z ]*PRIVATE KEY', '-----')),
  'secret key env name': new RegExp(p('SUPABASE', '_SECRET', '_KEY')),
  'JWT secret env name': new RegExp(p('SUPABASE', '_JWT', '_SECRET')),
  'old console secrets': new RegExp(p('(CONSOLE_PASSWORD', '_HASH|SESSION', '_SECRET)')),
  // A long JWT-shaped literal (anon/service keys in the legacy format) must not be committed either.
  'JWT literal': /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/,
};
const TEXT = /\.(html|js|mjs|cjs|ts|mts|json|css|webmanifest|toml|txt|md|svg)$|(^|\/)_(headers|redirects)$/;

const SHIPPED_DIRS = ['public', 'netlify', 'console/public', 'console/netlify'];
const shipped = SHIPPED_DIRS.flatMap((d) => walk(d, { filter: (f) => TEXT.test(f) }));

// Gitignored build output (bundles, generated agent prompts, headers) is exempt from NAME-based scans only.
const GENERATED = /(^|\/)(_generated|dist)\/|(^|\/)(config\.js|_headers|sw-manifest\.js)$/;

describe('no secret literal in anything that ships (public/, netlify/, console/public and console/netlify)', () => {
  it('finds files to scan (guards against a silently empty scan)', () => {
    expect(shipped.length).toBeGreaterThan(0);
  });
  // Key-shaped patterns only (prefix + 16+ key characters): bundled supabase-js legitimately contains the bare prefix.
  // Name-based patterns skip generated, gitignored output (_generated, dist, config.js, _headers, sw-manifest.js).
  for (const [label, re] of Object.entries(SECRET_PATTERNS)) {
    it(`no ${label}`, () => {
      const nameBased = /env name|old console/.test(label);
      const hits = shipped.filter((f) => !(nameBased && GENERATED.test(f))).filter((f) => re.test(read(f)));
      expect(hits).toEqual([]);
    });
  }
});

describe('browser code (public/js) follows the DOM and CSP rules from docs/07 section 2', () => {
  const js = walk('public/js', { filter: (f) => f.endsWith('.js') && !f.endsWith('/config.js') });
  const html = walk('public', { filter: (f) => f.endsWith('.html') }).filter((f) => !f.startsWith('public/dist/'));

  it('innerHTML / outerHTML / insertAdjacentHTML / document.write only inside lib/dom.js', () => {
    const bad = js.filter((f) => !f.endsWith('public/js/lib/dom.js'))
      .filter((f) => /\b(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\s*\(/.test(read(f)));
    expect(bad).toEqual([]);
  });
  it('no eval / new Function / constructor.constructor / getBuiltinModule (code-from-string and sandbox-escape routes)', () => {
    const bad = js.filter((f) => /\beval\s*\(|new\s+Function\s*\(|\bconstructor\s*\.\s*constructor\b|\[\s*['"]constructor['"]\s*\]\s*\[\s*['"]constructor['"]\s*\]|getBuiltinModule/.test(read(f)));
    expect(bad).toEqual([]);
  });
  it('config.js only ever exports SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and BUILD_ID (when present)', () => {
    const f = walk('public/js', { filter: (x) => x.endsWith('/config.js') })[0];
    if (!f) return; // generated at build; absent in a clean clone
    const names = [...read(f).matchAll(/export\s+const\s+(\w+)/g)].map((m) => m[1]).sort();
    expect(names).toEqual(['BUILD_ID', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_URL']);
  });
  it('HTML has no inline <script> bodies, no inline event handlers, no style="" (CSP)', () => {
    const bad = [];
    for (const f of html) {
      const s = read(f);
      if (/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>\s*\S/i.test(s)) bad.push(`${f}: inline script`);
      if (/\son[a-z]+\s*=\s*["']/i.test(s)) bad.push(`${f}: inline handler`);
      if (/\sstyle\s*=\s*["']/i.test(s)) bad.push(`${f}: style attribute`);
    }
    expect(bad).toEqual([]);
  });
  it('every HTML page links the manifest, both CSS files in order, declares lang and a viewport that allows zoom', () => {
    const bad = [];
    for (const f of html) {
      const s = read(f);
      if (!/<html[^>]*\blang="[a-z]{2}/i.test(s)) bad.push(`${f}: html lang`);
      if (!/rel="manifest"/.test(s)) bad.push(`${f}: manifest link`);
      if (s.indexOf('/css/tokens.css') < 0 || s.indexOf('/css/tokens.css') > s.indexOf('/css/app.css')) bad.push(`${f}: css order`);
      const vp = /<meta[^>]*name="viewport"[^>]*content="([^"]*)"/.exec(s)?.[1] ?? '';
      if (!vp || /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(vp)) bad.push(`${f}: viewport`);
      if ((s.match(/<h1\b/g) ?? []).length !== 1) bad.push(`${f}: needs exactly one h1 in the static HTML`);
      if (!/<main[^>]*id="main"/.test(s)) bad.push(`${f}: main#main`);
    }
    expect(bad).toEqual([]);
  });
});

describe('pages that must exist (docs/07 section 3)', () => {
  const pages = ['index', 'search', 'cleaner', 'book', 'bookings', 'booking', 'dashboard', 'jobs', 'job', 'schedule',
    'earnings', 'onboarding', 'account', 'membership', 'signin', 'signup', 'reset', 'welcome', 'admin',
    'how-it-works', 'resources', 'offline', '404', 'auth/callback', 'account/security'];
  it.each(pages)('public/%s.html exists', (name) => {
    expect(exists('public', `${name}.html`)).toBe(true);
  });
});
