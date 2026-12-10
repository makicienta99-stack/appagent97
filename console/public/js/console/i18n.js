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


/** For tests: load strings without fetch. */
export function setStrings(obj) { strings = obj; }
