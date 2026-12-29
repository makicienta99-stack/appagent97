// DOM helpers. Nodes are built with textContent and el(); innerHTML is never used (CSP + XSS rule, spec section 2).
import { t } from './i18n.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const SVG_NS = 'http://www.w3.org/2000/svg';

function appendChildren(node, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) appendChildren(node, c);
    else node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** el('button', { class: 'btn', onclick: fn, disabled: true, dataset: { id: 1 } }, 'text', node) */
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class' || k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) node.style.setProperty(p, val); // CSSOM is allowed by CSP
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  appendChildren(node, children);
  return node;
}

export function clear(node) { node.replaceChildren(); return node; }

// ---- live-region announcements ----
let live;
function region(politeness) {
  const id = `cc-live-${politeness}`;
  let r = document.getElementById(id);
  if (!r) {
    r = el('div', { id, class: 'visually-hidden', 'aria-live': politeness, 'aria-atomic': 'true' });
    if (politeness === 'assertive') r.setAttribute('role', 'alert'); else r.setAttribute('role', 'status');
    document.body.append(r);
  }
  return r;
}
export function announce(msg, politeness = 'polite') {
  live = region(politeness === 'assertive' ? 'assertive' : 'polite');
  live.textContent = '';
  setTimeout(() => { live.textContent = msg; }, 50);
}

// ---- icons (24px stroke icons, decorative) ----
const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4',
  calendar: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20a7.5 7.5 0 0 1 15 0',
  briefcase: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4.5l3 1.5',
  dollar: 'M12 3v18M16 7.5c0-1.7-1.8-3-4-3s-4 1.3-4 3 1.8 2.6 4 3 4 1.3 4 3-1.8 3-4 3-4-1.3-4-3',
  login: 'M14 4h5v16h-5M10 8l4 4-4 4M14 12H4',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  help: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01',
  share: 'M12 15V4M8 8l4-4 4 4M6 12v8h12v-8',
  inbox: 'M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5',
};
export function icon(name, { size } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (size) { svg.setAttribute('width', size); svg.setAttribute('height', size); }
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.help);
  svg.append(p);
  return svg;
}

// ---- toasts ----
export function toast(message, { kind = 'success', actionLabel, onAction, duration = 8000 } = {}) {
  let r = $('.toast-region');
  if (!r) { r = el('div', { class: 'toast-region', 'aria-live': 'polite' }); document.body.append(r); }
  const node = el('div', { class: `toast glass${kind === 'error' ? ' toast--error' : kind === 'success' ? ' toast--success' : ''}` }, el('span', null, message));
  if (actionLabel && onAction) node.append(el('button', { class: 'toast__action', type: 'button', onclick: () => { onAction(); node.remove(); } }, actionLabel));
  r.append(node);
  if (!(kind === 'error' && actionLabel)) setTimeout(() => node.remove(), Math.max(6000, duration));
  return node;
}

// ---- sheets: native <dialog>, focus trap + Esc built in, focus returns to the trigger ----
/**
 * openSheet({ title, content, actions: [{ label, variant: 'primary'|'destructive'|'secondary', value, keepOpen, autofocus, onClick }], cancelLabel })
 * Resolves `result` with the chosen action's value (or 'cancel'). Cancel is always present, first in DOM (shown last on mobile).
 */
export function openSheet({ title, content, actions = [], cancelLabel = t('common.cancel'), cancelFocus = false, labelledBy } = {}) {
  const trigger = document.activeElement;
  const titleId = labelledBy || `sheet-title-${Math.random().toString(36).slice(2, 8)}`;
  const dialog = el('dialog', { class: 'sheet glass', 'aria-labelledby': titleId });
  let resolve;
  const result = new Promise((r) => { resolve = r; });
  let answer = 'cancel';
  const done = (value) => { answer = value; dialog.close(); };
  const buttons = [el('button', { class: 'btn', type: 'button', autofocus: cancelFocus, onclick: () => done('cancel') }, cancelLabel)];
  for (const a of actions) {
    const b = el('button', {
      class: `btn${a.variant === 'primary' ? ' btn--primary' : a.variant === 'destructive' ? ' btn--destructive' : ''}`,
      type: 'button', autofocus: a.autofocus,
      onclick: async () => { if (a.onClick) await a.onClick({ dialog, button: b, close: done }); if (!a.keepOpen) done(a.value ?? a.label); },
    }, a.label);
    buttons.push(b);
  }
  dialog.append(el('div', { class: 'sheet__handle', 'aria-hidden': 'true' }),
    el('div', { class: 'sheet__body' }, el('h2', { class: 'sheet__title', id: titleId }, title), content, el('div', { class: 'sheet__actions' }, buttons)));
  dialog.addEventListener('close', () => { dialog.remove(); if (trigger && trigger.focus && document.contains(trigger)) trigger.focus(); resolve(answer); });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, result, close: done };
}

// ---- shared page states ----
export function skeletons(count = 3, kind = 'card') {
  const wrap = el('div', { 'aria-busy': 'true', class: 'stack' });
  for (let i = 0; i < count; i++) wrap.append(el('span', { class: `skeleton skeleton--${kind}`, 'aria-hidden': 'true' }));
  return wrap;
}

export function emptyState({ iconName = 'inbox', titleKey, bodyKey, cta }) {
  const node = el('div', { class: 'empty' }, el('div', { class: 'empty__icon' }, icon(iconName)),
    el('h2', { class: 'empty__title' }, t(titleKey)), bodyKey && el('p', null, t(bodyKey)));
  if (cta) node.append(cta.href ? el('a', { class: 'btn btn--primary', href: cta.href }, cta.label) : el('button', { class: 'btn btn--primary', type: 'button', onclick: cta.onClick }, cta.label));
  return node;
}

export function errorState({ titleKey = 'error.generic.title', bodyKey = 'error.generic.body', onRetry }) {
  const node = el('div', { class: 'empty', role: 'alert' }, el('div', { class: 'empty__icon' }, icon('help')),
    el('h2', { class: 'empty__title' }, t(titleKey)), el('p', null, t(bodyKey)));
  if (onRetry) node.append(el('button', { class: 'btn btn--primary', type: 'button', onclick: onRetry }, t('common.retry')));
  return node;
}

// ---- small shared widgets (cleaner cards, profile, bookings) ----
export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
export function avatar(name, large = false) {
  return el('span', { class: `avatar${large ? ' avatar--l' : ''}`, 'aria-hidden': 'true' }, initials(name));
}
/** Stars + value. avg is 0..5, rendered only when there is at least one review. */
export function ratingEl(avg, count) {
  const label = `${t('common.rating', { rating: Number(avg).toFixed(1) })}, ${t('common.reviewsCount', { count })}`;
  const stars = el('span', { class: 'rating__stars' });
  stars.style.setProperty('--pct', `${Math.max(0, Math.min(5, Number(avg))) / 5 * 100}%`);
  return el('span', { class: 'rating', role: 'img', 'aria-label': label }, stars, el('span', { class: 'rating__value', 'aria-hidden': 'true' }, Number(avg).toFixed(1)), el('span', { 'aria-hidden': 'true' }, `(${count})`));
}
const BG = { completed: ['badge--success', '\u2713'], pending: ['badge--warning', '\u2026'], none: ['badge--neutral', '\u2013'] };
/** Background-check badge: text always visible; only the vendor-fed value `completed` is ever shown as completed. */
export function bgBadge(status) {
  const [cls, glyph] = BG[status] || BG.none;
  return el('span', { class: `badge ${cls}` }, el('span', { 'aria-hidden': 'true' }, glyph), t(`cleaner.badge.bg.${BG[status] ? status : 'none'}`));
}
const PILL = { requested: 'requested', accepted: 'accepted', declined: 'declined', canceled: 'cancelled', expired: 'cancelled', completed: 'completed' };
export function statusPill(status) {
  return el('span', { class: `pill pill--${PILL[status] || 'requested'}` }, t(`status.${status}`));
}

export function setBusy(button, busy) {
  if (busy) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
}

export function pathId(prefixIndex = 1) { return decodeURIComponent(location.pathname.split('/').filter(Boolean)[prefixIndex] || ''); }
export function focusHeading(root = document) { const h = root.querySelector('h1, h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: false }); } }
