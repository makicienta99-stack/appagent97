// Bookings: read-only list from admin_list_bookings(), filtered by status. No addresses, phones or emails.
import { adminRpc, loading, failure, selectField, bookingPill, moreControls, PAGE_SIZE } from './common.js';
import { el } from '../lib/dom.js';
import { formatWindow, formatMoney } from '../lib/format.js';
import { t } from '../lib/i18n.js';

const STATUSES = ['requested', 'accepted', 'declined', 'canceled', 'expired', 'completed'];

export async function render(panel, ctx) {
  let status = new URLSearchParams(location.search).get('status');
  if (!STATUSES.includes(status)) status = '';
  let rows = [];
  let total = 0;
  const results = el('div', { class: 'stack', 'aria-live': 'polite' });
  panel.replaceChildren(
    selectField({ id: 'booking-status', label: t('admin.bookings.filter'), value: status,
      options: [['', t('admin.filter.all')], ...STATUSES.map((s) => [s, t(`status.${s}`)])], onChange: (v) => { status = v; load(false); } }),
    results);

  async function load(append) {
    if (!append) { rows = []; results.replaceChildren(loading()); }
    const { data, error } = await adminRpc('admin_list_bookings', { p_status: status || null, p_from: null, p_to: null, p_limit: PAGE_SIZE, p_offset: rows.length });
    if (error) { results.replaceChildren(failure(error, () => load(append))); return; }
    rows = rows.concat(data || []);
    total = rows.length ? Number(rows[0].total_count) : 0;
    if (!rows.length) { results.replaceChildren(el('div', { class: 'empty' }, el('p', null, t('admin.bookings.empty')))); return; }
    results.replaceChildren(
      el('ul', { class: 'list' }, ...rows.map((b) => el('li', null, el('div', { class: 'list-row' },
        el('span', { class: 'list-row__main' },
          el('span', { class: 'list-row__title' }, formatWindow(b.service_date, b.time_window)),
          el('span', { class: 'list-row__sub' }, `${b.customer_name || '—'} · ${b.cleaner_name || '—'}`),
          el('span', { class: 'list-row__sub' }, `${t(`service.${b.service_id}`)} · ${t(`service.size.${b.home_size}`)} · ${b.zip}`)),
        el('span', { class: 'stack-s' }, bookingPill(b.status), el('span', { class: 'price' }, formatMoney(b.total_cents))))))),
      ...moreControls({ shown: rows.length, total, onMore: () => load(true) }));
  }
  await load(false);
}
