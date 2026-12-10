// Confirm sheet built on native <dialog> (focus trap + Esc). Resolves true when onConfirm succeeded.
import { t } from '../lib/i18n.js';
import { attr, node } from './common.js';

let seq = 0;

/**
 * openSheet({ title, body, fieldLabel, confirmKey, destructive, onConfirm(value) -> null | errorKey })
 * onConfirm returns null on success (sheet closes) or an i18n key to show inside the sheet.
 */
export function openSheet({ title, body, fieldLabel, confirmKey, destructive = false, onConfirm, trigger }) {
  return new Promise((resolve) => {
    const id = `sheet-${++seq}`;
    const dlg = attr(node('dialog', 'sheet glass'), { 'aria-labelledby': `${id}-t` });
    const titleEl = attr(node('h2', 'sheet__title', title), { id: `${id}-t` });
    const err = attr(node('div', 'banner banner--error'), { role: 'alert', hidden: true });
    const parts = [attr(node('div', 'sheet__handle'), { 'aria-hidden': 'true' }), titleEl, body ? node('p', '', body) : null];
    let field = null;
    if (fieldLabel) {
      field = attr(node('textarea', 'textarea'), { id: `${id}-f`, rows: '3', maxlength: '300' });
      parts.push(node('div', 'field', attr(node('label', 'field__label', fieldLabel), { for: `${id}-f` }), field));
    }
    const cancel = attr(node('button', 'btn', t('common.cancel')), { type: 'button' });
    const ok = attr(node('button', destructive ? 'btn btn--destructive' : 'btn btn--primary', t(confirmKey)), { type: 'button' });
    parts.push(err, node('div', 'sheet__actions', cancel, ok));
    dlg.append(node('div', 'sheet__body', ...parts));

    let done = false;
    let busy = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      if (trigger && trigger.isConnected) trigger.focus();
      resolve(v);
    };
    cancel.addEventListener('click', () => !busy && finish(false));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (!busy) finish(false);
    });
    ok.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      ok.setAttribute('aria-busy', 'true');
      err.hidden = true;
      let key = null;
      try {
        key = await onConfirm(field ? field.value.trim() : '');
      } catch {
        key = 'error.generic.body';
      }
      busy = false;
      ok.removeAttribute('aria-busy');
      if (key) {
        err.textContent = t(key);
        err.hidden = false;
      } else {
        finish(true);
      }
    });
    document.body.append(dlg);
    dlg.showModal();
    (field || ok).focus();
  });
}
