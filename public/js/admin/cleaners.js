// Cleaners: the review queue from admin_list_cleaners() and the ONLY admin write, admin_set_cleaner_status().
// Approve, request changes (note required) and suspend (note required). The server checks the role, aal2 and the allowed
// status edges, and writes one admin_audit row per change. Background-check status is shown, never editable
// (no partner is connected; "Completed" can only come from a vendor integration later).
import { adminRpc, loading, failure, selectField, statusBadge, moreControls, PAGE_SIZE } from './common.js';
import { el, announce, openSheet, setBusy, toast } from '../lib/dom.js';
import { formatDate, formatMoney, formatLanguages } from '../lib/format.js';
import { t } from '../lib/i18n.js';
import { setFieldError, clearFieldError } from '../lib/auth-form.js';

const STATUSES = ['pending_review', 'changes_requested', 'approved', 'suspended', 'draft'];
// Edges the server allows (admin_set_cleaner_status); the buttons follow them, the server still decides.
const ACTIONS = [
  { to: 'approved', from: ['pending_review', 'suspended'], labelKey: 'admin.cleaners.approve', doneKey: 'admin.cleaners.approved', note: false, primary: true },
  { to: 'changes_requested', from: ['pending_review', 'approved'], labelKey: 'admin.cleaners.reject', doneKey: 'admin.cleaners.rejected', note: true },
  { to: 'suspended', from: ['pending_review', 'approved', 'changes_requested'], labelKey: 'admin.cleaners.suspend', doneKey: 'admin.cleaners.suspended', note: true, danger: true },
];

export async function render(panel, ctx) {
  const param = new URLSearchParams(location.search).get('status');
  let status = param === 'all' ? '' : STATUSES.includes(param) ? param : 'pending_review';
  let rows = [];
  let total = 0;
  const results = el('div', { class: 'stack', 'aria-live': 'polite' });
  panel.replaceChildren(
    selectField({ id: 'cleaner-status', label: t('admin.bookings.filter'), value: status,
      options: [['', t('admin.filter.all')], ...STATUSES.map((s) => [s, t(`cleaner.status.${s}`)])], onChange: (v) => { status = v; load(false); } }),
    results,
    el('p', { class: 'text-2' }, t('admin.cleaners.bg.vendor')));

  async function load(append) {
    if (!append) { rows = []; results.replaceChildren(loading()); }
    const { data, error } = await adminRpc('admin_list_cleaners', { p_status: status || null, p_limit: PAGE_SIZE, p_offset: rows.length });
    if (error) { results.replaceChildren(failure(error, () => load(append))); return; }
    rows = rows.concat(data || []);
    total = rows.length ? Number(rows[0].total_count) : 0;
    if (!rows.length) { results.replaceChildren(el('div', { class: 'empty' }, el('p', null, t(status === 'pending_review' ? 'admin.cleaners.pending.empty' : 'admin.cleaners.empty')))); return; }
    results.replaceChildren(
      el('h2', { class: 'section-title' }, status === 'pending_review' ? `${t('admin.cleaners.pending')} (${total})` : t('admin.cleaners.title')),
      ...rows.map(card),
      ...moreControls({ shown: rows.length, total, onMore: () => load(true) }));
  }

  function card(c) {
    const bgKind = { completed: 'success', pending: 'warning', none: 'neutral' }[c.background_check_status] || 'neutral';
    const services = (c.services || []).filter((s) => s.is_active);
    const actions = ACTIONS.filter((a) => a.from.includes(c.status));
    const title = `cleaner-${c.cleaner_id}`;
    return el('article', { class: 'card stack-s', 'aria-labelledby': title },
      el('div', { class: 'row row--between' }, el('h3', { class: 'card__title', id: title }, c.display_name), statusBadge(c.status)),
      c.submitted_at && el('p', { class: 'card__meta' }, t('admin.cleaners.submitted', { date: formatDate(c.submitted_at, { year: 'numeric' }) })),
      el('div', { class: 'badges' },
        el('span', { class: `badge badge--${bgKind}` }, t(`cleaner.badge.bg.${c.background_check_status}`))),
      el('details', null,
        el('summary', null, t('admin.cleaners.details')),
        el('div', { class: 'stack-s' },
          c.bio && el('p', null, c.bio),
          el('p', null, el('strong', null, `${t('cleaner.languages')}: `), formatLanguages(c.languages || [])),
          el('p', null, el('strong', null, `${t('cleaner.onboarding.zips')}: `), (c.zips || []).join(', ') || '—'),
          el('p', null, el('strong', null, `${t('cleaner.services')}: `)),
          services.length
            ? el('ul', null, ...services.map((s) => el('li', null, `${t(`service.${s.service_id}`)}, ${t(`service.size.${s.home_size}`)}: ${formatMoney(s.price_cents)}`)))
            : el('p', null, t('cleaner.services.empty')))),
      actions.length > 0 && el('div', { class: 'row' }, ...actions.map((a) => el('button', {
        class: `btn${a.primary ? ' btn--primary' : a.danger ? ' btn--destructive' : ''}`, type: 'button',
        'aria-label': `${t(a.labelKey)}: ${c.display_name}`, onclick: () => review(c, a),
      }, t(a.labelKey)))));
  }

  /** Confirm sheet. Changes-requested and suspended need a note (the cleaner reads it). */
  async function review(c, action) {
    const note = action.note ? el('textarea', { class: 'textarea', id: 'review-note', rows: 4, maxlength: 500, required: true }) : null;
    const field = note && el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'review-note' }, t('admin.cleaners.note')), note);
    const failBox = el('p', { class: 'field__error', role: 'alert' });
    failBox.style.setProperty('display', 'none');
    const { result } = openSheet({
      title: t(action.labelKey),
      content: el('div', { class: 'stack-s' }, el('p', null, c.display_name), field, failBox),
      actions: [{
        label: t(action.labelKey), variant: action.danger ? 'destructive' : 'primary', keepOpen: true, value: 'done',
        onClick: async ({ button, close }) => {
          failBox.style.setProperty('display', 'none');
          if (field) {
            clearFieldError(field);
            if (!note.value.trim()) { setFieldError(field, t('admin.cleaners.note.required')); note.focus(); return; }
          }
          setBusy(button, true);
          const { error } = await adminRpc('admin_set_cleaner_status', { p_cleaner_id: c.cleaner_id, p_status: action.to, p_note: note ? note.value.trim() : null });
          setBusy(button, false);
          if (error) {
            failBox.textContent = t(error.code === 'invalid_transition' ? 'error.invalid_transition' : error.key);
            failBox.style.setProperty('display', 'block');
            return;
          }
          close('done');
        },
      }],
    });
    if ((await result) === 'done') {
      announce(t(action.doneKey));
      toast(t(action.doneKey), { kind: 'success' });
      await load(false);
    }
  }

  await load(false);
}
