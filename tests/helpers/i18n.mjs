// Reads the real i18n files so tests never hardcode UI copy (copy belongs to Wren).
import { readJson } from './paths.mjs';

export const EN = readJson('public/i18n/en.json');
export const ES = readJson('public/i18n/es.json');

/** Same placeholder syntax as the app: {name}. */
export const fill = (str, params = {}) => str.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
export const en = (key, params) => {
  if (!(key in EN)) throw new Error(`test bug: unknown EN key ${key}`);
  return fill(EN[key], params);
};
export const es = (key, params) => {
  if (!(key in ES)) throw new Error(`test bug: unknown ES key ${key}`);
  return fill(ES[key], params);
};
export const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// Console strings (English only).
export const CEN = readJson('console/public/i18n/en.json');
export const cen = (key, params) => {
  if (!(key in CEN)) throw new Error(`test bug: unknown console key ${key}`);
  return fill(CEN[key], params);
};
