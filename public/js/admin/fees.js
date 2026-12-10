// Fees: the server's rates, read-only (marketplace_settings, membership_plans: select for everyone, no client writes).
// Nothing is calculated here, and "Collected" says plainly that payments are not connected.
import { select } from '../lib/api.js';
import { loading, failure, percent } from './common.js';
import { el } from '../lib/dom.js';
import { formatMoney } from '../lib/format.js';
import { getLang } from '../lib/i18n.js';
import { t } from '../lib/i18n.js';

export async function render(panel) {
  panel.replaceChildren(loading());
  const [settings, plans] = await Promise.all([
    select('marketplace_settings', { columns: 'key, value_int' }),
    select('membership_plans', { columns: 'id, price_cents, active' }),
  ]);
  const error = settings.error || plans.error;
  if (error) { panel.replaceChildren(failure(error, () => render(panel))); return; }
  const s = Object.fromEntries((settings.data || []).map((r) => [r.key, r.value_int]));
  const plan = Object.fromEntries((plans.data || []).map((r) => [r.id, r]));
  const lang = getLang() === 'es' ? 'es-US' : 'en-US';
  const row = (label, value) => el('div', { class: 'list-row' }, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, label), el('span', { class: 'list-row__sub' }, value)));
  const dash = '—';
  panel.replaceChildren(
    el('ul', { class: 'list' },
      el('li', null, row(t('admin.fees.booking'), s.booking_fee_bps !== undefined ? percent(s.booking_fee_bps, lang) : dash)),
      el('li', null, row(t('admin.fees.commission'), s.commission_bps !== undefined ? percent(s.commission_bps, lang) : dash)),
      el('li', null, row(t('admin.fees.membership'), plan.pro_boost && s.commission_pro_boost_bps !== undefined
        ? `${formatMoney(plan.pro_boost.price_cents)} · ${percent(s.commission_pro_boost_bps, lang)}` : dash))),
    el('p', { class: 'text-2' }, t('admin.fees.note')),
    el('section', { class: 'card stack-s', 'aria-labelledby': 'collected-title' },
      el('h2', { class: 'card__title', id: 'collected-title' }, t('admin.fees.collected')),
      el('p', null, t('admin.fees.collected.soon'))));
}
