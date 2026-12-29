// /jobs: Requests / Upcoming / Past tabs.
import { t } from '../lib/i18n.js';
import { clear } from '../lib/dom.js';
import { node, attr, pageHeading, loadingBlock, errorBlock, emptyBlock, jobList, listMyBookings, effectiveStatus } from './common.js';

const TABS = ['requests', 'upcoming', 'past'];
const TAB_KEY = { requests: 'cleaner.jobs.tab.requests', upcoming: 'bookings.tab.upcoming', past: 'bookings.tab.past' };
const EMPTY_KEY = { requests: 'cleaner.dash.requests.empty', upcoming: 'cleaner.dash.upcoming.empty', past: 'bookings.past.empty' };

export function partition(rows) {
  const out = { requests: [], upcoming: [], past: [] };
  for (const b of rows) {
    const s = effectiveStatus(b);
    if (s === 'requested') out.requests.push(b);
    else if (s === 'accepted') out.upcoming.push(b);
    else out.past.push(b);
  }
  out.requests.sort((a, b) => Date.parse(a.reply_by) - Date.parse(b.reply_by));
  out.upcoming.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  out.past.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  return out;
}

export async function renderJobs(root) {
  let active = 'requests';
  let data = null;
  const head = node('div', 'row row--between', pageHeading('nav.jobs'));
  const refresh = attr(node('button', 'btn btn--small', t('common.refresh')), { type: 'button' });
  head.append(refresh);
  const status = attr(node('p', 'visually-hidden'), { role: 'status' });
  const body = node('div', '');
  clear(root);
  root.append(head, status, body);

  function draw() {
    clear(body);
    const tabs = attr(node('div', 'tabs'), { role: 'tablist', 'aria-label': t('nav.jobs') });
    TABS.forEach((k) => {
      const b = attr(node('button', 'tab', t(TAB_KEY[k])), {
        type: 'button', role: 'tab', id: `tab-${k}`, 'aria-controls': 'tabpanel', 'aria-selected': String(k === active), tabindex: k === active ? '0' : '-1',
      });
      b.addEventListener('click', () => { active = k; draw(); body.querySelector(`#tab-${k}`).focus(); });
      b.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        active = TABS[(TABS.indexOf(k) + d + TABS.length) % TABS.length];
        draw();
        body.querySelector(`#tab-${active}`).focus();
      });
      tabs.append(b);
    });
    const panel = attr(node('div', 'tabpanel'), { role: 'tabpanel', id: 'tabpanel', 'aria-labelledby': `tab-${active}` });
    const rows = data[active];
    panel.append(rows.length ? jobList(rows) : emptyBlock(EMPTY_KEY[active], null));
    body.append(tabs, panel);
  }

  async function load(announceDone) {
    refresh.setAttribute('aria-busy', 'true');
    if (!data) { clear(body); body.append(loadingBlock()); }
    const { rows, error } = await listMyBookings(null);
    refresh.removeAttribute('aria-busy');
    if (error) {
      if (!data) { clear(body); body.append(errorBlock(() => load(false))); }
      return;
    }
    data = partition(rows);
    draw();
    if (announceDone) status.textContent = t('common.results', { count: rows.length });
  }

  refresh.addEventListener('click', () => load(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root.isConnected) load(false); });
  await load(false);
}
