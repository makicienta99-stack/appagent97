// Overview: counts from admin_overview(). Each count links to its list.
import { adminRpc, loading, failure } from './common.js';
import { el } from '../lib/dom.js';
import { t } from '../lib/i18n.js';

const BOOKING_STATUS = [['requested', 'bookings_requested'], ['accepted', 'bookings_accepted'], ['completed', 'bookings_completed'],
  ['declined', 'bookings_declined'], ['canceled', 'bookings_canceled'], ['expired', 'bookings_expired']];

const tile = (labelKey, value, href) => el('a', { class: 'stat card--link', href }, el('span', { class: 'stat__label' }, t(labelKey)), el('span', { class: 'stat__value' }, String(value ?? 0)));
const plain = (label, value) => el('div', { class: 'stat' }, el('span', { class: 'stat__label' }, label), el('span', { class: 'stat__value' }, String(value ?? 0)));

export async function render(panel, { navigate }) {
  panel.replaceChildren(loading());
  const { data, error } = await adminRpc('admin_overview');
  if (error) { panel.replaceChildren(failure(error, () => render(panel, { navigate }))); return; }
  const o = Array.isArray(data) ? data[0] : data;     // a table function: one row
  if (!o) { panel.replaceChildren(failure({ code: 'unknown' }, () => render(panel, { navigate }))); return; }
  const go = (view) => `/admin?view=${view}`;
  panel.replaceChildren(
    el('div', { class: 'stats' },
      tile('admin.overview.users', o.users_total, go('users')),
      tile('admin.overview.cleaners', o.cleaners, go('cleaners')),
      tile('admin.overview.pending', o.cleaners_pending_review, `${go('cleaners')}&status=pending_review`),
      tile('admin.overview.bookingsTotal', o.bookings_total, go('bookings'))),
    el('h2', { class: 'section-title' }, t('admin.bookings.title')),
    el('div', { class: 'stats' }, ...BOOKING_STATUS.map(([s, col]) => plain(t(`status.${s}`), o[col]))));
}
