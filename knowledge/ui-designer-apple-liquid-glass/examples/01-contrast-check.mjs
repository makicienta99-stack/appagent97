// Proves example 01: label tokens meet the HIG/WCAG minimum (4.5:1) on glass composited over the
// WORST-CASE content (pure white and pure black scrolling underneath), in light and dark.
// Blur averages the backdrop; worst case is a uniform extreme. Runnable: `node 01-contrast-check.mjs`
import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync(new URL('./01-glass-tokens.css', import.meta.url), 'utf8');
const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
const tok = (block, name) => block.match(new RegExp(`--${name}:\\s*([^;]+);`))[1].trim();
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgba = (s) => { const m = s.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/); return [[+m[1], +m[2], +m[3]], +m[4]]; };
const over = ([fg, a], bg) => fg.map((c, i) => c * a + bg[i] * (1 - a));
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const report = [];
for (const [mode, block] of [['light', light], ['dark', dark]]) {
  const glass = rgba(tok(block, 'cc-glass-bg'));
  for (const label of ['cc-label', 'cc-label-secondary']) {
    for (const [bgName, bg] of [['white content', [255, 255, 255]], ['black content', [0, 0, 0]]]) {
      const r = ratio(hex(tok(block, label)), over(glass, bg));
      report.push(`${mode} ${label} on glass over ${bgName}: ${r.toFixed(2)}:1`);
      assert.ok(r >= 4.5, report.at(-1));
    }
  }
  const accent = hex(tok(block, 'cc-accent'));
  const onAccent = mode === 'light' ? [255, 255, 255] : [0, 0, 0];
  report.push(`${mode} button text on accent: ${ratio(onAccent, accent).toFixed(2)}:1`);
  assert.ok(ratio(onAccent, accent) >= 4.5, report.at(-1));
}
console.log(report.join('\n'));
console.log('example 01: all label/glass and button contrasts >= 4.5:1 on worst-case backgrounds — passed');
