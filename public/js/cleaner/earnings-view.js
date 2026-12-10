// /earnings: previews only. Payments are not connected, so nothing is shown as paid.
import { t } from '../lib/i18n.js';
import { clear } from '../lib/dom.js';
import {
  node, attr, pageHeading, loadingBlock, errorBlock, emptyBlock, jobList, listMyBookings, money, sumPayout, monthNY,
} from './common.js';

export function summarize(rows) {
  const done = rows.filter((b) => b.status === 'completed');
  const month = monthNY();
  return {
    done,
    month: sumPayout(done.filter((b) => String(b.service_date).slice(0, 7) === month)),
    total: sumPayout(done),
    upcoming: sumPayout(rows.filter((b) => b.status === 'accepted')),
  };
}

export async function renderEarnings(root) {
  clear(root);
  root.append(pageHeading('nav.earnings'), loadingBlock());
  const { rows, error } = await listMyBookings(['completed', 'accepted'], 200);
  clear(root);
  root.append(pageHeading('nav.earnings'));
  if (error) return root.append(errorBlock(() => renderEarnings(root)));
  const s = summarize(rows);
  const tile = (k, v) => node('div', 'stat', node('p', 'stat__label', t(k)), node('p', 'stat__value', money(v)));
  root.append(
    attr(node('div', 'banner', node('span', 'banner__text', t('cleaner.dash.earnings.soon'))), { role: 'note' }),
    node('div', 'stats', tile('cleaner.earnings.month', s.month), tile('cleaner.earnings.total', s.total), tile('cleaner.earnings.upcoming', s.upcoming)),
    node('h2', '', t('cleaner.earnings.jobs')),
  );
  const done = s.done.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  root.append(done.length ? jobList(done) : emptyBlock('cleaner.earnings.empty.title', 'cleaner.earnings.empty.body'));
}
