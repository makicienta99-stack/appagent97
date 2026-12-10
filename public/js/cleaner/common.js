// Shared helpers for the cleaner area (Kai-B). Uses only the §7 contracts of lib/*.
import { supabase } from '../lib/supabase-client.js';
import { t } from '../lib/i18n.js';
import { el, clear, announce } from '../lib/dom.js';
import { formatMoney, formatWindow } from '../lib/format.js';

export const BOOKING_COLS =
  'id,service_id,home_size,zip,service_date,time_window,starts_at,ends_at,reply_by,status,price_cents,commission_bps,commission_cents,cleaner_payout_cents';
export const CLEANER_COLS =
  'id,display_name,bio,years_experience,languages,status,review_note,is_listed,background_check_status,rating_avg,rating_count';
export const TZ = 'America/New_York';

/** Set attributes safely: true -> empty attribute, false/null/undefined -> skipped. */
export function attr(node, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    node.setAttribute(k, v === true ? '' : String(v));
  }
  return node;
}

/** Small element helper: tag, class string, children. Events are attached by callers. */
export function node(tag, cls, ...children) {
  return el(tag, cls ? { class: cls } : {}, ...children.filter((c) => c !== null && c !== undefined && c !== false));
}

export function lang() {
  return document.documentElement.lang === 'es' ? 'es-US' : 'en-US';
}

/** 'YYYY-MM-DD' (service_date) -> Date at 12:00 UTC so it formats to the same calendar day in New York. */
export function dateOnly(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function formatDay(str) {
  return new Intl.DateTimeFormat(lang(), { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(dateOnly(str));
}

/** Today in New York as 'YYYY-MM-DD'. */
export function todayNY() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function monthNY() {
  return todayNY().slice(0, 7);
}

/** Weekday names, index 0 = Sunday (matches availability_rules.weekday, extract(dow)). */
export function weekdayName(i, style = 'long') {
  return new Intl.DateTimeFormat(lang(), { timeZone: 'UTC', weekday: style }).format(new Date(Date.UTC(2024, 0, 7 + i, 12)));
}

export function effectiveStatus(b) {
  if (b.status === 'requested' && b.reply_by && Date.parse(b.reply_by) < Date.now()) return 'expired';
  return b.status;
}

const PILL = { requested: 'pill--requested', accepted: 'pill--accepted', declined: 'pill--declined', canceled: 'pill--cancelled', expired: 'pill--cancelled', completed: 'pill--completed' };
export function statusPill(status) {
  return node('span', `pill ${PILL[status] || 'pill--requested'}`, t(`status.${status}`));
}

export function bgBadge(status) {
  const s = status === 'pending' || status === 'completed' ? status : 'none';
  const cls = s === 'completed' ? 'badge--success' : s === 'pending' ? 'badge--warning' : 'badge--neutral';
  return node('span', `badge ${cls}`, t(`cleaner.badge.bg.${s}`));
}

export function money(cents) {
  return formatMoney(cents ?? 0);
}

/** Map a PostgREST error to an i18n key. */
export function dbErrorKey(error) {
  if (!error) return null;
  if (error.code === '42501' || error.status === 401 || error.status === 403) return 'error.forbidden';
  if (error.key) return error.key;
  return 'error.generic.body';
}

export async function getMyCleaner(userId) {
  const { data, error } = await supabase.from('cleaner_profiles').select(CLEANER_COLS).eq('id', userId).maybeSingle();
  return { cleaner: data || null, error };
}

/** Bookings visible to this cleaner (RLS). Never reads booking_addresses. */
export async function listMyBookings(statuses, limit = 100) {
  let q = supabase.from('bookings').select(BOOKING_COLS).order('starts_at', { ascending: true }).limit(limit);
  if (statuses) q = q.in('status', statuses);
  const { data, error } = await q;
  return { rows: data || [], error };
}

export function sumPayout(rows) {
  return rows.reduce((n, b) => n + (b.cleaner_payout_cents || 0), 0);
}

export function loadingBlock() {
  return node(
    'div',
    'stack',
    attr(node('p', 'visually-hidden', t('common.loading')), { role: 'status' }),
    attr(node('div', 'stack-s', node('span', 'skeleton skeleton--card'), node('span', 'skeleton skeleton--card')), { 'aria-hidden': 'true' }),
  );
}

export function errorBlock(onRetry, textKey = 'error.generic.body') {
  const btn = node('button', 'btn btn--small', t('common.retry'));
  btn.type = 'button';
  btn.addEventListener('click', onRetry);
  return attr(node('div', 'banner banner--error', node('div', 'banner__text', node('strong', '', t('error.generic.title')), node('p', '', t(textKey))), btn), { role: 'alert' });
}

export function emptyBlock(titleKey, bodyKey, cta) {
  const box = node('div', 'empty', node('p', 'empty__title', t(titleKey)), bodyKey ? node('p', '', t(bodyKey)) : null);
  if (cta) box.append(cta);
  return box;
}

export function linkButton(href, key, cls = 'btn btn--primary') {
  return attr(node('a', cls, t(key)), { href });
}

/** One bookings row (link to /jobs/:id). */
export function jobRow(b, { showPayout = true } = {}) {
  const status = effectiveStatus(b);
  const main = node(
    'div',
    'list-row__main',
    node('p', 'list-row__title', `${t(`service.${b.service_id}`)}, ${t(`service.size.${b.home_size}`)}`),
    node('p', 'list-row__sub', formatWindow(b.service_date, b.time_window)),
    node('p', 'list-row__sub', b.zip),
    showPayout ? node('p', 'list-row__sub', `${t('cleaner.request.youGet')}: ${money(b.cleaner_payout_cents)}`) : null,
    statusPill(status),
  );
  const a = attr(node('a', 'list-row', main, node('span', 'list-row__chevron')), { href: `/jobs/${b.id}` });
  attr(a.querySelector('.list-row__chevron'), { 'aria-hidden': 'true' });
  return node('li', '', a);
}

export function jobList(rows, opts) {
  return node('ul', 'list', ...rows.map((b) => jobRow(b, opts)));
}

/** Run cb(isOnline) now and on connectivity changes. Returns an unsubscribe fn. */
export function watchOnline(cb) {
  const on = () => cb(true);
  const off = () => cb(false);
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  cb(navigator.onLine);
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
  };
}

export function focusHeading(root) {
  const h = root.querySelector('h1, h2');
  if (h) {
    h.setAttribute('tabindex', '-1');
    h.focus();
  }
}

export function pageHeading(key) {
  return node('h1', '', t(key));
}

export { clear, announce, t, el, supabase };
