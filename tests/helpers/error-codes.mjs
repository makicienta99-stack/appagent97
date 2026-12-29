// Parses the "Server error codes -> i18n keys" table out of docs/07-app-spec.md (section 5),
// so the spec stays the single source of truth for the contract tests.
import { read } from './paths.mjs';

/** @returns {{code: string, keys: string[], redirect: boolean}[]} */
export function specErrorCodes() {
  const doc = read('docs/07-app-spec.md');
  const start = doc.indexOf('### Server error codes');
  const end = doc.indexOf('## 6.', start);
  const section = doc.slice(start, end);
  const rows = [];
  for (const line of section.split('\n')) {
    if (!line.startsWith('|') || /^\|\s*-/.test(line) || /^\|\s*Code\s*\|/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) {
      const code = /^`([a-z_]+)`/.exec(cells[i])?.[1]; // trailing *(G3)* tags are allowed
      if (!code) continue; // "anything else" row
      // Drop parenthetical notes ("(by `context`)", "(also `create_booking`: ...)") so only mapping keys remain.
      const keyCell = cells[i + 1].replace(/\([^)]*\)/g, '');
      const keys = [...keyCell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      rows.push({ code, keys, redirect: /redirect/i.test(cells[i + 1]) });
    }
  }
  return rows;
}
