// i18n: flat dot-keys from /i18n/{en,es}.json. No DOM or storage access at import time (unit-testable in Node).
// Language order: localStorage['cc.lang'] -> profiles.preferred_language (applied by app-shell) -> navigator.language -> 'en'.
const LANGS = ['en', 'es'];
const STORE_KEY = 'cc.lang';
let lang = 'en';
let messages = {};
const warned = new Set();
const listeners = new Set();

function readStored() {
  try { const v = localStorage.getItem(STORE_KEY); return LANGS.includes(v) ? v : null; } catch { return null; }
}

export function detectLang() {
  const stored = readStored();
  if (stored) return stored;
  const nav = (typeof navigator !== 'undefined' && navigator.language) || 'en';
  return nav.toLowerCase().startsWith('es') ? 'es' : 'en';
}

export function hasStoredLang() { return readStored() !== null; }
export function getLang() { return lang; }
export function setMessages(l, dict) { lang = l; messages = dict || {}; }
export function has(key) { return Object.prototype.hasOwnProperty.call(messages, key); }

export function t(key, params) {
  let s = messages[key];
  if (params && params.count === 1 && messages[`${key}.one`] !== undefined) s = messages[`${key}.one`];
  if (s === undefined) {
    if (!warned.has(key)) { warned.add(key); if (typeof console !== 'undefined') console.warn(`[i18n] missing key: ${key}`); }
    return key;
  }
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined && params[k] !== null ? String(params[k]) : m));
}

async function load(l) {
  const res = await fetch(`/i18n/${l}.json`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`i18n ${l} ${res.status}`);
  return res.json();
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((n) => {
    for (const pair of n.dataset.i18nAttr.split(';')) {
      const i = pair.indexOf(':');
      if (i > 0) n.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
    }
  });
}

export async function initI18n() {
  let l = detectLang();
  try { setMessages(l, await load(l)); }
  catch { try { l = 'en'; setMessages(l, await load('en')); } catch { setMessages('en', {}); } }
  document.documentElement.lang = l;
  applyI18n(document);
  return l;
}

export function onLangChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }

export async function setLang(next, { persist = true } = {}) {
  if (!LANGS.includes(next) || next === lang) return;
  setMessages(next, await load(next));
  if (persist) { try { localStorage.setItem(STORE_KEY, next); } catch { /* private mode */ } }
  document.documentElement.lang = next;
  applyI18n(document);
  listeners.forEach((cb) => { try { cb(next); } catch (e) { console.error(e); } });
}
