// Browser modules that do not need a DOM: line diff and the SSE parser. No network.
import { describe, it, expect } from 'vitest';
import { diffLines, countChanges, withContext, splitLines } from '../public/js/console/diff.js';
import { readSse } from '../public/js/console/sse.js';

describe('diff.js', () => {
  it('marks added, removed and unchanged lines with line numbers', () => {
    const d = diffLines('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(d.map((l) => `${l.type}:${l.text}`)).toEqual(['ctx:a', 'del:b', 'add:B', 'ctx:c', 'add:d']);
    expect(countChanges(d)).toEqual({ added: 2, removed: 1 });
    expect(d.find((l) => l.text === 'd').newNo).toBe(4);
  });
  it('new and deleted files', () => {
    expect(countChanges(diffLines('', 'x\ny\n'))).toEqual({ added: 2, removed: 0 });
    expect(countChanges(diffLines('x\ny\n', ''))).toEqual({ added: 0, removed: 2 });
  });
  it('collapses long unchanged runs, keeping the hidden lines for "Show unchanged lines"', () => {
    const old = Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n');
    const neu = old.replace('l15', 'L15');
    const parts = withContext(diffLines(old, neu), 3);
    const gaps = parts.filter((p) => p.kind === 'gap');
    expect(gaps.length).toBe(2);
    expect(gaps.reduce((n, g) => n + g.lines.length, 0) + parts.filter((p) => p.kind === 'line').length).toBe(31);
  });
  it('splitLines handles CRLF and no trailing newline', () => {
    expect(splitLines('a\r\nb')).toEqual(['a', 'b']);
  });
});

describe('sse.js', () => {
  const body = (chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } });
  it('parses frames split across chunks and ignores malformed ones', async () => {
    const got = [];
    await readSse(body(['event: text\ndata: {"del', 'ta":"Hi"}\n\n', 'event: bad\ndata: {oops\n\n', 'event: done\ndata: {"status":"done"}\n\n']), (e, d) => got.push([e, d]));
    expect(got).toEqual([['text', { delta: 'Hi' }], ['done', { status: 'done' }]]);
  });
});
