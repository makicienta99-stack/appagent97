// Users: searchable, read-only list from admin_list_users(). Names, roles and dates only (no emails, no phones).
// There is deliberately no control that changes a role: roles change only by the leader's SQL (D-013, D-016, D-019).
import { adminRpc, loading, failure, moreControls, PAGE_SIZE } from './common.js';
import { el } from '../lib/dom.js';
import { formatDate } from '../lib/format.js';
import { t } from '../lib/i18n.js';

export async function render(panel, ctx) {
  let search = '';
  let rows = [];
  let total = 0;
  let timer;
  const input = el('input', { class: 'input', id: 'user-search', type: 'search', maxlength: 60, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const results = el('div', { class: 'stack', 'aria-live': 'polite' });
  panel.replaceChildren(
    el('p', { class: 'text-2' }, t('admin.users.readonly')),
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'user-search' }, t('admin.users.searchName')), input),
    results);

  async function load(append) {
    if (!append) { rows = []; results.replaceChildren(loading()); }
    const { data, error } = await adminRpc('admin_list_users', { p_search: search || null, p_limit: PAGE_SIZE, p_offset: rows.length });
    if (error) { results.replaceChildren(failure(error, () => load(append))); return; }
    rows = rows.concat(data || []);
    total = rows.length ? Number(rows[0].total_count) : 0;
    draw();
  }

  function draw() {
    if (!rows.length) { results.replaceChildren(el('div', { class: 'empty' }, el('p', null, t('admin.users.empty')))); return; }
    results.replaceChildren(
      el('ul', { class: 'list' }, ...rows.map((u) => el('li', null,
        el('div', { class: 'list-row' }, el('span', { class: 'list-row__main' },
          el('span', { class: 'list-row__title' }, u.full_name || '—'),
          el('span', { class: 'list-row__sub' }, `${t(`role.${u.role}`)} · ${t('admin.users.joined', { date: formatDate(u.created_at, { year: 'numeric' }) })}`)))))),
      ...moreControls({ shown: rows.length, total, onMore: () => load(true) }));
  }

  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { search = input.value.trim(); load(false); }, 300); });
  await load(false);
}
