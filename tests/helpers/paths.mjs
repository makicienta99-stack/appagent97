// Shared file helpers for unit tests and e2e setup (no secrets, no network).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const abs = (...p) => path.join(ROOT, ...p);
export const exists = (...p) => fs.existsSync(abs(...p));
export const read = (...p) => fs.readFileSync(abs(...p), 'utf8');
export const readJson = (...p) => JSON.parse(read(...p));

const SKIP_DIRS = new Set(['node_modules', '.git', '.netlify', 'test-results']);

/** Recursively list files under `dir` (relative to ROOT). Missing dir -> []. */
export function walk(dir, { skip = SKIP_DIRS, filter = () => true } = {}) {
  const start = abs(dir);
  if (!fs.existsSync(start)) return [];
  const out = [];
  const visit = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!skip.has(e.name)) visit(full);
      } else if (filter(full)) {
        out.push(path.relative(ROOT, full));
      }
    }
  };
  visit(start);
  return out.sort();
}

/** Parse the YAML-ish frontmatter of an agent file (flat keys + a `skills:` list). */
export function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!m) return {};
  const out = {};
  let listKey = null;
  for (const line of m[1].split('\n')) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) { out[listKey].push(item[1].trim()); continue; }
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    if (kv[2] === '') { listKey = kv[1]; out[listKey] = []; continue; }
    listKey = null;
    out[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}
