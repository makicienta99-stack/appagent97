import { initPage } from '../lib/app-shell.js';
import { $, el, clear, announce, skeletons, emptyState, errorState, statusPill } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';
import { select } from '../lib/api.js';
import { formatMoney, formatWindow } from '../lib/format.js';

const ctx = await initPage({ titleKey: 'bookings.title', nav: 'customer', guard: { roles: ['customer'] } });
if (ctx) {
  const root = $('#root');
  let rows = null; let tab = 'upcoming'; let busy = false;
  const OPEN = ['requested', 'accepted'];

  const card = (b) => el('li', null, el('a', { class: 'card card--link', href: `/bookings/${encodeURIComponent(b.id)}` },
    el('div', { class: 'row row--between' }, el('h3', { class: 'card__title' }, t('bookings.card.with', { name: b.cleaner_profiles?.display_name || '' })), statusPill(b.status)),
    el('p', { class: 'card__meta' }, `${t(`service.${b.service_id}`)} · ${formatWindow(b.service_date, b.time_window)}`),
    el('p', { class: 'price' }, formatMoney(b.total_cents))));

  function render() {
    clear(root); root.setAttribute('aria-busy', 'false');
    const list = rows.filter((b) => (tab === 'upcoming') === OPEN.includes(b.status)).sort((a, b) => (tab === 'upcoming' ? a.starts_at.localeCompare(b.starts_at) : b.starts_at.localeCompare(a.starts_at)));
    const tabs = ['upcoming', 'past'].map((k) => el('button', { class: 'tab', role: 'tab', id: `tab-${k}`, 'aria-selected': String(tab === k), 'aria-controls': 'panel', tabindex: tab === k ? '0' : '-1',
      onclick: () => { tab = k; render(); $(`#tab-${k}`).focus(); },
      onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { tab = tab === 'upcoming' ? 'past' : 'upcoming'; render(); $(`#tab-${tab}`).focus(); } } }, t(`bookings.tab.${k}`)));
    root.append(el('div', { class: 'row row--between' }, el('div', { class: 'tabs', role: 'tablist' }, tabs), el('button', { class: 'btn btn--ghost', type: 'button', onclick: load }, t('common.refresh'))));
    const panel = el('div', { class: 'tabpanel', id: 'panel', role: 'tabpanel', 'aria-labelledby': `tab-${tab}` });
    if (list.length) panel.append(el('ul', { class: 'stack list-reset', style: { 'list-style': 'none', padding: '0' } }, list.map(card)));
    else if (tab === 'upcoming') panel.append(emptyState({ iconName: 'calendar', titleKey: 'bookings.empty.title', bodyKey: 'bookings.empty.body', cta: { label: t('bookings.empty.cta'), href: '/search' } }));
    else panel.append(el('p', { class: 'text-2' }, t('bookings.past.empty')));
    root.append(panel);
  }

  async function load() {
    if (busy) return; busy = true;
    clear(root); root.setAttribute('aria-busy', 'true'); root.append(skeletons(3));
    const { data, error } = await select('bookings', { columns: 'id, status, service_id, service_date, time_window, starts_at, total_cents, cleaner_profiles(display_name)', order: { column: 'starts_at', ascending: true } });
    busy = false;
    if (error) { clear(root); root.setAttribute('aria-busy', 'false'); if (!navigator.onLine) root.append(el('p', { class: 'banner banner--error', role: 'alert' }, t('bookings.offline'))); root.append(errorState({ titleKey: 'bookings.error.title', bodyKey: 'bookings.error.body', onRetry: load })); return; }
    const before = rows;
    rows = data || [];
    if (before) rows.forEach((b) => { const o = before.find((x) => x.id === b.id); if (o && o.status !== b.status) announce(t('status.changed', { id: b.id.slice(0, 8), status: t(`status.${b.status}`) })); });
    render();
  }
  onLangChange(() => { if (rows) render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && rows) load(); });
  await load();
}
