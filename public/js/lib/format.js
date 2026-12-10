// Formatting with Intl (en-US / es-US, America/New_York). Money is integer cents; there is no fee math here.
import { getLang, t } from './i18n.js';

const TZ = 'America/New_York';
const loc = () => (getLang() === 'es' ? 'es-US' : 'en-US');

export function formatMoney(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return '';
  return new Intl.NumberFormat(loc(), { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 100);
}

// 'YYYY-MM-DD' is a calendar date, not an instant: format it without time-zone shifting.
function parse(input) {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const [y, m, d] = input.split('-').map(Number);
    return { date: new Date(Date.UTC(y, m - 1, d, 12)), tz: 'UTC' };
  }
  return { date: input instanceof Date ? input : new Date(input), tz: TZ };
}

export function formatDate(input, opts) {
  const { date, tz } = parse(input);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(loc(), { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', ...opts }).format(date);
}

export function formatDateTime(input) {
  const { date } = parse(input);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(loc(), { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatWindow(date, window) {
  return `${formatDate(date)}, ${t(`book.time.window.${window}`)}`;
}

// Calendar helpers in New York time (ISO 'YYYY-MM-DD').
export function todayISO(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offsetDays));
  return d.toISOString().slice(0, 10);
}

export function formatList(items) {
  try { return new Intl.ListFormat(loc(), { style: 'long', type: 'conjunction' }).format(items); } catch { return items.join(', '); }
}

/** Language names from Intl (no extra strings): ['en','es'] -> 'English and Spanish' / 'ingles y espanol'. */
export function formatLanguages(codes) {
  let dn = null;
  try { dn = new Intl.DisplayNames([loc()], { type: 'language' }); } catch { /* old browser */ }
  return formatList((codes || []).map((c) => { try { return dn ? dn.of(c) : c; } catch { return c; } }));
}
