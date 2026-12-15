// Server error code -> Wren's string key. The server sends stable codes only (never upstream text), so the
// browser never shows raw errors. A key missing from en.json falls back to a generic key (see `keyFor`).
import { hasKey } from './i18n.js';

const APPROVE = {
  code_required: 'console.mfa.error.code',
  wrong_code: 'console.approve.error.code',
  locked: 'console.approve.error.locked',
  stale_base: 'console.approve.error.conflict',
  checks_failed: 'console.approve.error.checks',
  self_review: 'console.approve.error.selfreview',
  code_reused: 'console.approve.error.code',
  role_sql_verdict_required: 'console.proposals.flag.sql',
  validation_failed: 'console.diff.denied',
  deploy_warning_ack_required: 'console.deploys.warn',
  deploy_limit_reached: 'console.deploys.stop',
  override_phrase_mismatch: 'console.deploys.override.error',
  batch_too_large: 'console.approve.error.toomany',
  same_file: 'console.approve.error.samefile',
  expired: 'console.approve.error.expired',
  not_pending: 'console.approve.error.checks',
  offline: 'console.approve.error.offline',
};

const CHAT = {
  rate_limited: 'console.chat.error.limit',
  offline: 'console.chat.error.offline',
  budget_reached: 'console.chat.error.budget',
  refusal: 'console.chat.error.refusal',
};

const COMMON = {
  offline: 'console.offline',
  rate_limited: 'console.error.rate',
  not_allowed: 'console.error.forbidden',
  forbidden: 'console.error.forbidden',
  unavailable: 'console.error.unavailable',
  not_configured: 'console.error.unavailable',
};

/** Pick the string key for a server code in a context ('approve' | 'chat' | 'common'). */
export function keyFor(code, context = 'common', fallback = 'console.error.generic') {
  const table = context === 'approve' ? APPROVE : context === 'chat' ? CHAT : {};
  const key = table[code] ?? COMMON[code];
  if (key && hasKey(key)) return key;
  return fallback;
}
