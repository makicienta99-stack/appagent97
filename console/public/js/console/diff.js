// Line diff for the review screen (pure functions, no DOM; unit-tested in console/tests/client.test.mjs).
// Trims the common prefix and suffix, then runs an LCS on the middle. If the middle is too large for an LCS
// within a phone's memory, the middle is shown as a whole replacement (still exact, just less granular).

const MAX_CELLS = 4_000_000;

export function splitLines(text) {
  if (text === '' || text === undefined || text === null) return [];
  const lines = String(text).split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop(); // trailing newline is not an extra empty line
  return lines;
}

/** -> [{ type: 'ctx'|'add'|'del', oldNo, newNo, text }] */
export function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const out = [];
  for (let i = 0; i < start; i++) out.push({ type: 'ctx', oldNo: i + 1, newNo: i + 1, text: a[i] });
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n * m > MAX_CELLS) {
    midA.forEach((text, i) => out.push({ type: 'del', oldNo: start + i + 1, newNo: null, text }));
    midB.forEach((text, j) => out.push({ type: 'add', oldNo: null, newNo: start + j + 1, text }));
  } else {
    // LCS table (lengths of suffixes), then walk forward.
    const w = m + 1;
    const L = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        L[i * w + j] = midA[i] === midB[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) { out.push({ type: 'ctx', oldNo: start + i + 1, newNo: start + j + 1, text: midA[i] }); i++; j++; }
      // Removed lines before added ones (the usual reading order for a replacement).
      else if (i < n && (j >= m || L[(i + 1) * w + j] >= L[i * w + j + 1])) { out.push({ type: 'del', oldNo: start + i + 1, newNo: null, text: midA[i] }); i++; }
      else { out.push({ type: 'add', oldNo: null, newNo: start + j + 1, text: midB[j] }); j++; }
    }
  }
  for (let k = 0; k < a.length - endA; k++) out.push({ type: 'ctx', oldNo: endA + k + 1, newNo: endB + k + 1, text: a[endA + k] });
  return out;
}

export function countChanges(lines) {
  let added = 0;
  let removed = 0;
  for (const l of lines) { if (l.type === 'add') added++; else if (l.type === 'del') removed++; }
  return { added, removed };
}

/**
 * Collapse unchanged runs to `context` lines around each change.
 * -> [{ kind: 'line', line } | { kind: 'gap', hidden: n }]
 */
export function withContext(lines, context = 3) {
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, i) => {
    if (l.type !== 'ctx') for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true;
  });
  const out = [];
  let gap = [];
  const flush = () => { if (gap.length) { out.push({ kind: 'gap', hidden: gap.length, lines: gap }); gap = []; } };
  lines.forEach((line, i) => {
    if (keep[i]) { flush(); out.push({ kind: 'line', line }); } else gap.push(line);
  });
  flush();
  return out;
}
