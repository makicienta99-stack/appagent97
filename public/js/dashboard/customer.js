import { el, clear, skeletons, errorState } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { select } from '../lib/api.js';
import { formatMoney, formatWindow } from '../lib/format.js';
import { statusPill } from '../lib/dom.js';

export async function renderCustomerDashboard(root, { profile }) {
  clear(root); root.append(skeletons(2));
  const [bk, props] = await Promise.all([
    select('bookings', { columns: 'id, status, service_id, service_date, time_window, starts_at, total_cents, cleaner_profiles(display_name)', order: { column: 'starts_at', ascending: false }, limit: 20 }),
    select('properties', { columns: 'id, label, address_line, city, zip', limit: 5 }),
  ]);
  clear(root);
  if (bk.error) { root.append(errorState({ bodyKey: 'dash.error', onRetry: () => renderCustomerDashboard(root, { profile }) })); return; }
  const all = bk.data || [];
  const upcoming = all.filter((b) => ['requested', 'accepted'].includes(b.status)).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const recent = all.slice(0, 3);
  const row = (b) => el('li', null, el('a', { class: 'list-row', href: `/bookings/${encodeURIComponent(b.id)}` }, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, t('bookings.card.with', { name: b.cleaner_profiles?.display_name || '' })), el('span', { class: 'list-row__sub' }, `${formatWindow(b.service_date, b.time_window)} · ${formatMoney(b.total_cents)}`)), statusPill(b.status)));
  root.append(el('h1', null, profile.full_name ? t('dash.welcome', { name: profile.full_name }) : t('dash.title')),
    el('section', { 'aria-labelledby': 'd-next' }, el('div', { class: 'section-title' }, el('h2', { id: 'd-next' }, t('dash.customer.next'))),
      upcoming ? el('ul', { class: 'list' }, row(upcoming)) : el('div', { class: 'stack-s' }, el('p', { class: 'text-2' }, t('dash.customer.none')), el('a', { class: 'btn btn--primary', href: '/search' }, t('dash.customer.book')))),
    el('section', { 'aria-labelledby': 'd-saved' }, el('div', { class: 'section-title' }, el('h2', { id: 'd-saved' }, t('dash.customer.saved'))),
      (props.data || []).length ? el('ul', { class: 'list' }, props.data.map((p) => el('li', { class: 'list-row' }, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, p.label || p.address_line), el('span', { class: 'list-row__sub' }, `${p.address_line}, ${p.city} ${p.zip}`))))) : el('p', { class: 'text-2' }, t('dash.customer.saved.empty'))),
    recent.length ? el('section', { 'aria-labelledby': 'd-rec' }, el('div', { class: 'section-title' }, el('h2', { id: 'd-rec' }, t('dash.customer.recent')), el('a', { href: '/bookings' }, t('common.seeAll', { topic: t('nav.bookings') }))), el('ul', { class: 'list' }, recent.map(row))) : null);
}
export const render = renderCustomerDashboard;
export default renderCustomerDashboard;
