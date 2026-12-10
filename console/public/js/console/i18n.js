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

/**
 * Keys requested from Wren (handoff) that en.json does not have yet. Used only while the key is missing, so the
 * UI never shows a raw key. Delete an entry once Wren adds the key.
 */
export const PENDING = {
  'console.chat.job.toggle': 'Long task (runs in the background, up to 15 minutes)',
  'console.chat.job.running': '{name} is working on a long task. You can leave this page and come back.',
  'console.chat.job.failed': 'The long task stopped before it finished. Try again.',
  'console.chat.warn.time': 'The reply hit the time limit. Turn on "Long task" for bigger jobs.',
  'console.chat.warn.cutoff': 'The reply was cut off because it was too long. Ask for a shorter answer.',
  'console.chat.error.refusal': "{name} can't help with that request. Try rephrasing it.",
  'console.chat.error.budget': "Today's agent budget is used up. Try again tomorrow.",
  'console.chat.proposal.rejected': 'The proposed change was blocked by the safety checks and was not saved.',
  'console.chat.review.recorded': 'Review recorded: {verdict}.',
  'console.approve.error.samefile': 'Two selected proposals change the same file. Approve them one at a time.',
  'console.approve.error.toomany': 'Too many files for one commit (20 at most). Select fewer proposals.',
  'console.approve.error.expired': 'This proposal expired. Ask the agent to propose it again.',
  'console.error.unavailable': "The console can't reach a service right now. Try again in a few minutes.",
  'console.proposals.id': 'Proposal {id}',
  'console.proposals.flag.origins': 'Adds links or scripts from other sites: {origins}',
  'console.proposals.gate.notes': 'Reviewer notes',
};

/** Like t(), but uses the PENDING English text while Wren's key is missing (no console warning). */
export function tp(key, params = {}) {
  if (hasKey(key) || !(key in PENDING)) return t(key, params);
  return PENDING[key].replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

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
