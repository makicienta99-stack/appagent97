// WCAG 2.2 contrast check for public/css/tokens.css. Run: node docs/design/contrast-check.mjs
// Text pairs need 4.5:1, UI/focus pairs 3:1. Glass is composited over worst-case white AND black.
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../../public/css/tokens.css', import.meta.url), 'utf8');
const cons = fs.readFileSync(new URL('../../console/public/css/tokens.css', import.meta.url), 'utf8');
const di = css.indexOf('@media (prefers-color-scheme: dark)');
const root = css.slice(0, di), darkBlk = css.slice(di, css.indexOf('/* Glass material: one class'));
const parse = (b) => Object.fromEntries([...b.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = parse(root); const dark = { ...light, ...parse(darkBlk) };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgba = (s) => { const m = s.match(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/); return m ? [[+m[1], +m[2], +m[3]], +m[4]] : [hex(s), 1]; };
const over = ([fg, a], bg) => fg.map((c, i) => c * a + bg[i] * (1 - a));
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const T = 4.5, U = 3;
const text = [ // [fg, bg, min]
  ['text','bg',T],['text','surface',T],['text','surface-2',T],['text-2','bg',T],['text-2','surface',T],['text-2','surface-2',T],
  ['text-3','bg',T],['text-3','surface',T],['text-3','surface-2',T],
  ['brand-text','bg',T],['brand-text','surface',T],['brand-text','brand-tint',T],['text','brand-tint',T],
  ['on-brand','brand',T],['on-brand','brand-hover',T],['on-brand','brand-active',T],['on-danger','danger',T],
  ['danger-fg','bg',T],['danger-fg','surface',T],
  ['success','success-bg',T],['warning','warning-bg',T],['danger-fg','danger-bg',T],['info','info-bg',T],['neutral','neutral-bg',T],
  ['success','surface',T],['warning','surface',T],['info','surface',T],
  ['diff-add','diff-add-bg',T],['diff-del','diff-del-bg',T],['text','diff-add-bg',T],['text','diff-del-bg',T],
  // UI components and focus (3:1)
  ['border-strong','bg',U],['border-strong','surface',U],['focus','bg',U],['focus','surface',U],['focus','surface-2',U],
  ['brand','surface',U],['brand','bg',U],['star','surface',U],
];
let fail = 0; const out = [];
const check = (mode, label, fg, bg, min) => { const r = ratio(fg, bg); const ok = r >= min; if (!ok) fail++; out.push(`${ok ? 'PASS' : 'FAIL'} ${mode.padEnd(5)} ${label.padEnd(46)} ${r.toFixed(2)}:1 (min ${min})`); };
for (const [mode, t] of [['light', light], ['dark', dark]]) {
  const c = (n) => { const v = t['color-' + n]; if (!v) throw new Error('missing token color-' + n); return hex(v); };
  for (const [f, b, min] of text) check(mode, `${f} on ${b}`, c(f), c(b), min);
  // Glass: composited over worst-case white and black content underneath
  const glass = rgba(t['glass-bg']);
  for (const [bn, bg] of [['white', [255, 255, 255]], ['black', [0, 0, 0]]]) {
    const gl = over(glass, bg);
    for (const k of ['glass-text', 'glass-text-2', 'glass-brand']) check(mode, `${k} on glass over ${bn}`, hex(t[k]), gl, T);
    check(mode, `tab indicator (brand) vs glass over ${bn}`, hex(t['glass-brand']), gl, U);
  }
  // Solid fallback glass
  for (const k of ['glass-text', 'glass-text-2', 'glass-brand']) check(mode, `${k} on solid glass fallback`, hex(t[k]), hex(t['glass-bg-solid']), T);
}
// Console tokens must be an exact copy
if (cons !== css) { fail++; out.push('FAIL console/public/css/tokens.css differs from public/css/tokens.css'); } else out.push('PASS console tokens identical to app tokens');
console.log(out.join('\n'));
console.log(fail ? `\n${fail} FAILED` : `\nAll ${out.length - 1} pairs pass WCAG 2.2 AA`);
process.exit(fail ? 1 : 0);
