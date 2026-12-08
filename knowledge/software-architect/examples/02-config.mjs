// Example 02: twelve-factor config for a Netlify Function — read every setting from the environment
// once, validate it, fail fast with a safe message, and never log values.
// Runnable: `node 02-config.mjs`
const SPEC = {
  SUPABASE_URL: { required: true, pattern: /^https:\/\/[a-z0-9]{20}\.supabase\.co$/ },
  SUPABASE_PUBLISHABLE_KEY: { required: true, pattern: /^sb_publishable_/ },
  SUPABASE_SECRET_KEY: { required: false, secret: true, pattern: /^sb_secret_/ },
  ANTHROPIC_API_KEY: { required: true, secret: true, pattern: /^sk-ant-/ },
  CONTEXT: { required: false, oneOf: ['production', 'deploy-preview', 'branch-deploy', 'dev'] },
};

export function loadConfig(get) {
  const cfg = {}, errors = [];
  for (const [name, rule] of Object.entries(SPEC)) {
    const v = get(name);
    if (v == null || v === '') { if (rule.required) errors.push(`${name} is missing`); continue; }
    if (rule.pattern && !rule.pattern.test(v)) errors.push(`${name} has the wrong format`);   // never echo the value
    if (rule.oneOf && !rule.oneOf.includes(v)) errors.push(`${name} must be one of ${rule.oneOf.join(', ')}`);
    cfg[name] = v;
  }
  if (errors.length) throw new Error('Configuration error: ' + errors.join('; '));
  return Object.freeze(cfg);
}
// In a Function: const config = loadConfig((k) => Netlify.env.get(k));

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const good = { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', ANTHROPIC_API_KEY: 'sk-ant-' + 'x'.repeat(20), CONTEXT: 'deploy-preview' };
  const cfg = loadConfig((k) => good[k]);
  assert.equal(cfg.CONTEXT, 'deploy-preview');
  assert.ok(Object.isFrozen(cfg));
  const bad = { ...good, ANTHROPIC_API_KEY: 'oops-pasted-the-wrong-thing-123', SUPABASE_PUBLISHABLE_KEY: '' };
  assert.throws(() => loadConfig((k) => bad[k]), (e) => {
    assert.match(e.message, /ANTHROPIC_API_KEY has the wrong format/);
    assert.match(e.message, /SUPABASE_PUBLISHABLE_KEY is missing/);
    assert.ok(!e.message.includes('oops-pasted'), 'value never echoed');
    return true;
  });
  console.log('example 02: env-only config, validated, fail-fast without leaking values — passed');
}
