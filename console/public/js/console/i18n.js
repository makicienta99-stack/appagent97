// Console strings (English only): Wren's console/public/i18n/en.json, flat dot-keys with {placeholders}.
let strings = {};

export async function initI18n() {
  const res = await fetch('/i18n/en.json', { credentials: 'same-origin' });
  strings = res.ok ? await res.json() : {};
}

/** Missing key -> the key itself plus a console.warn (QA's parity test fails on any). */
export function t(key, params = {}) {
  const s = strings[key];
  if (typeof s !== 'string') {
    console.warn(`i18n: missing key ${key}`);
    return key;
  }
  return s.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

export const hasKey = (key) => typeof strings[key] === 'string';

/** Apply data-i18n="key" (textContent) and data-i18n-attr="aria-label:key;placeholder:key" under root. */
export function applyI18n(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of node.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':').map((x) => x.trim());
      if (attr && key) node.setAttribute(attr, t(key));
    }
  }
}

/** For tests: load strings without fetch. */
export function setStrings(obj) { strings = obj; }
