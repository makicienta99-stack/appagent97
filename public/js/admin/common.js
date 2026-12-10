// Shared bits for the admin views (owner: supabase-auth-engineer). Read-only lists plus one write
// (admin_set_cleaner_status). Every call is an admin_* RPC: the server checks role = admin and aal2 itself, so
// this UI hides nothing that matters. There is no control here for roles, prices, fees, memberships or background checks.
import { rpc } from '../lib/api.js';
import { el, skeletons, errorState } from '../lib/dom.js';
import { t } from '../lib/i18n.js';

export const PAGE_SIZE = 25;

/** adminRpc('admin_list_users', {...}) -> { data, error }. api.js already sends mfa_required to /account/security. */
export const adminRpc = (name, args) => rpc(name, args);

export const loading = () => skeletons(3, 'card');

/** Error panel with a retry. A `not_allowed` answer means the account lost its admin role: say so, no retry. */
export function failure(error, onRetry) {
  if (error && error.code === 'not_allowed') {
    return el('div', { class: 'empty', role: 'alert' }, el('h2', { class: 'empty__title' }, t('admin.denied.title')), el('p', null, t('admin.denied.body')),
      el('a', { class: 'btn btn--primary', href: '/dashboard' }, t('nav.dashboard')));
  }
  return errorState({ onRetry });
}

/** Cleaner profile status -> badge. Text always shown (status is never color alone). */
export function statusBadge(status) {
  const kind = { approved: 'success', pending_review: 'warning', changes_requested: 'info', suspended: 'danger', draft: 'neutral' }[status] || 'neutral';
  return el('span', { class: `badge badge--${kind}` }, t(`cleaner.status.${status}`));
}

/** Booking status -> pill (classes from the visual spec; expired uses the canceled look). */
export function bookingPill(status) {
  const cls = { requested: 'requested', accepted: 'accepted', declined: 'declined', canceled: 'cancelled', expired: 'cancelled', completed: 'completed' }[status] || 'requested';
  return el('span', { class: `pill pill--${cls}` }, t(`status.${status}`));
}

/** A labelled select (visible label, 44 px control). `options`: [[value, label]]. */
export function selectField({ id, label, options, value, onChange }) {
  const sel = el('select', { class: 'select', id }, ...options.map(([v, text]) => el('option', { value: v, selected: v === value }, text)));
  sel.addEventListener('change', () => onChange(sel.value));
  return el('div', { class: 'field' }, el('label', { class: 'field__label', for: id }, label), sel);
}

/** Percent from basis points for DISPLAY of a server setting (no fee math in the browser). */
export function percent(bps, lang) {
  return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 2 }).format(Number(bps) / 10000);
}

/** "Showing n of total" count line plus a Show more button when rows remain. */
export function moreControls({ shown, total, onMore }) {
  const nodes = [el('p', { class: 'text-2', role: 'status' }, t('common.results', { count: total }))];
  if (shown < total) nodes.push(el('button', { class: 'btn', type: 'button', onclick: onMore }, t('admin.loadMore')));
  return nodes;
}
