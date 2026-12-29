// Cleaner "Today" dashboard, rendered by pages/dashboard.js through js/dashboard/cleaner.js.
import { t } from '../lib/i18n.js';
import { clear } from '../lib/dom.js';
import {
  node, attr, pageHeading, loadingBlock, errorBlock, emptyBlock, jobList, linkButton, getMyCleaner, listMyBookings, effectiveStatus,
  money, sumPayout, monthNY, bgBadge,
} from './common.js';

export async function renderCleanerDashboard(root, { profile } = {}) {
  clear(root);
  root.append(pageHeading('cleaner.dash.title'), loadingBlock());
  const [{ cleaner, error }, all] = await Promise.all([getMyCleaner(profile.id), listMyBookings(['requested', 'accepted', 'completed'], 200)]);
  clear(root);
  root.append(pageHeading('cleaner.dash.title'));
  if (error || all.error) return root.append(errorBlock(() => renderCleanerDashboard(root, { profile })));
  if (profile.full_name) root.append(node('p', 'text-2', t('dash.welcome', { name: profile.full_name })));

  const rows = all.rows;
  const requests = rows.filter((b) => effectiveStatus(b) === 'requested').sort((a, b) => Date.parse(a.reply_by) - Date.parse(b.reply_by));
  const upcoming = rows.filter((b) => b.status === 'accepted').sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const month = monthNY();
  const monthSum = sumPayout(rows.filter((b) => b.status === 'completed' && String(b.service_date).slice(0, 7) === month));

  // profile status
  if (!cleaner) {
    root.append(node('div', 'card stack-s', node('h2', '', t('cleaner.dash.setup')), node('p', '', t('cleaner.dash.setup.body')), linkButton('/onboarding', 'cleaner.dash.setup.cta')));
  } else if (cleaner.status !== 'approved') {
    const card = node('div', 'card stack-s', node('div', 'row', node('strong', '', t(`cleaner.status.${cleaner.status}`)), bgBadge(cleaner.background_check_status)), node('p', 'text-2', t(`cleaner.status.${cleaner.status}.help`)));
    if (cleaner.status === 'draft' || cleaner.status === 'changes_requested') card.append(linkButton('/onboarding', 'cleaner.dash.setup.cta'));
    root.append(card);
  }

  root.append(node('div', 'section-title', node('h2', '', t('cleaner.dash.requests'))));
  root.append(requests.length ? jobList(requests) : emptyBlock('cleaner.dash.requests.empty', null));
  root.append(node('div', 'section-title', node('h2', '', t('cleaner.dash.upcoming')), attr(node('a', '', t('common.seeAll', { topic: t('nav.jobs') })), { href: '/jobs' })));
  root.append(upcoming.length ? jobList(upcoming.slice(0, 5)) : emptyBlock('cleaner.dash.upcoming.empty', null, linkButton('/schedule', 'nav.schedule', 'btn')));

  root.append(
    node('div', 'section-title', node('h2', '', t('cleaner.dash.earnings')), attr(node('a', '', t('nav.earnings')), { href: '/earnings' })),
    node('div', 'stats', node('div', 'stat', node('p', 'stat__label', t('cleaner.earnings.month')), node('p', 'stat__value', money(monthSum)))),
    node('p', 'text-2', t('cleaner.dash.earnings.soon')),
    node('div', 'section-title', node('h2', '', t('cleaner.dash.membership'))),
    node('p', 'text-2', t('cleaner.dash.membership.soon')),
  );
}
