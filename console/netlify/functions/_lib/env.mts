// Environment access for console Functions. Values are read per call, never logged, never returned.
// Netlify.env is the runtime API; process.env is the fallback for tests and `netlify dev`.
export function env(name: string): string | undefined {
  const n = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }).Netlify;
  const v = n?.env?.get?.(name) ?? process.env[name];
  return v === undefined || v === '' ? undefined : v;
}

export function intEnv(name: string, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(env(name) ?? '', 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}
