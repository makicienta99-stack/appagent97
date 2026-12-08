// Example 03: turn a task list with dependencies into parallel waves, and catch file conflicts and
// cycles before delegating. Runnable: `node 03-waves.mjs`
export function planWaves(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) for (const d of t.deps) if (!byId.has(d)) throw new Error(`task ${t.id} depends on unknown ${d}`);
  const done = new Set(), waves = [];
  while (done.size < tasks.length) {
    const wave = tasks.filter((t) => !done.has(t.id) && t.deps.every((d) => done.has(d)));
    if (wave.length === 0) throw new Error('dependency cycle: ' + tasks.filter((t) => !done.has(t.id)).map((t) => t.id).join(', '));
    const owners = new Map();                       // two tasks in one wave must not edit the same file
    for (const t of wave) for (const f of t.files) {
      if (owners.has(f)) throw new Error(`file conflict in wave ${waves.length + 1}: ${f} (${owners.get(f)} and ${t.id})`);
      owners.set(f, t.id);
    }
    waves.push(wave.map((t) => `${t.id}:${t.owner}`));
    wave.forEach((t) => done.add(t.id));
  }
  return waves;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const T = (id, owner, deps, files = []) => ({ id, owner, deps, files });
  const plan = [
    T(1, 'ux-designer-apple-hig', [], ['docs/flows/reschedule.md', 'public/i18n/en.json']),
    T(2, 'ui-designer-apple-liquid-glass', [], ['docs/design/reschedule.md']),
    T(3, 'software-architect', [], ['docs/decisions.md']),
    T(4, 'supabase-integration-expert', [3], ['supabase/migrations/r.sql']),
    T(5, 'mobile-pwa-expert', [1, 2], ['public/js/reschedule.js']),
    T(6, 'security-expert', [4, 5]),
    T(7, 'qa-engineer', [4, 5], ['tests/e2e/reschedule.spec.ts']),
  ];
  assert.deepEqual(planWaves(plan), [
    ['1:ux-designer-apple-hig', '2:ui-designer-apple-liquid-glass', '3:software-architect'],
    ['4:supabase-integration-expert', '5:mobile-pwa-expert'],
    ['6:security-expert', '7:qa-engineer'],
  ]);
  assert.throws(() => planWaves([T(1, 'a', [2]), T(2, 'b', [1])]), /cycle/);
  assert.throws(() => planWaves([T(1, 'a', [], ['public/x.js']), T(2, 'b', [], ['public/x.js'])]), /file conflict/);
  console.log('example 03: design -> build -> gate waves, cycle and file-conflict detection — passed');
}
