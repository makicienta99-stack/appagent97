// Idle sign-out (docs/04 §5, ux-flows §10): after 15 minutes without input, sign out. A dialog warns 60 s before,
// with "Stay signed in" focused by default. Long agent replies count as activity while they stream.
import { el } from './dom.js';
import { t } from './i18n.js';

export const IDLE_MS = 15 * 60 * 1000;
export const WARN_MS = 60 * 1000;

let last = Date.now();
let timer = null;
let dialog = null;
let tick = null;
let onExpire = () => {};

export function markActive() { last = Date.now(); }

function closeWarning() {
  clearInterval(tick);
  tick = null;
  if (dialog?.open) dialog.close();
  dialog?.remove();
  dialog = null;
}

function showWarning() {
  if (dialog) return;
  const count = el('p', { id: 'cc-idle-body' });
  const left = () => Math.max(0, Math.ceil((last + IDLE_MS - Date.now()) / 1000));
  const update = () => { count.textContent = t('console.session.idle.body', { seconds: left() }); };
  update();
  const keep = el('button', { type: 'button', class: 'btn btn--primary', text: t('console.session.idle.keep'), onclick: () => { markActive(); closeWarning(); } });
  const out = el('button', { type: 'button', class: 'btn', text: t('console.session.idle.out'), onclick: () => { closeWarning(); onExpire(); } });
  dialog = el('dialog', { class: 'dialog glass', 'aria-labelledby': 'cc-idle-title', 'aria-describedby': 'cc-idle-body' },
    el('div', { class: 'dialog__body' },
      el('h2', { id: 'cc-idle-title', text: t('console.session.idle.title') }),
      count,
      el('div', { class: 'dialog__actions' }, out, keep)));
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); markActive(); closeWarning(); });
  document.body.append(dialog);
  dialog.showModal();
  keep.focus();
  // Update the visible count every 5 s only, so screen readers are not flooded.
  tick = setInterval(update, 5000);
}

function check() {
  const idle = Date.now() - last;
  if (idle >= IDLE_MS) { closeWarning(); stopIdle(); onExpire(); return; }
  if (idle >= IDLE_MS - WARN_MS) showWarning();
}

const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
const activity = () => { if (!dialog) markActive(); };

export function startIdle(expire) {
  onExpire = expire;
  markActive();
  for (const e of EVENTS) window.addEventListener(e, activity, { passive: true });
  clearInterval(timer);
  timer = setInterval(check, 1000);
}

export function stopIdle() {
  clearInterval(timer);
  timer = null;
  for (const e of EVENTS) window.removeEventListener(e, activity);
  closeWarning();
}
