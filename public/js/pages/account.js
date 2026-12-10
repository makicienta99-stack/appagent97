import { initPage, mountInstall } from '../lib/app-shell.js';
import { $, el, clear, toast, announce, setBusy } from '../lib/dom.js';
import { t, getLang, setLang, onLangChange } from '../lib/i18n.js';
import { updateProfile } from '../lib/api.js';
import { getSession, signOut } from '../lib/session.js';

const ctx = await initPage({ titleKey: 'account.title', nav: 'customer', guard: {} });
if (ctx) {
  const { profile } = ctx;
  const root = $('#root');
  const session = await getSession().catch(() => null);
  const email = session?.user?.email || '';
  let name = profile.full_name || ''; let phone = profile.phone || '';

  function render() {
    clear(root); root.setAttribute('aria-busy', 'false');
    const f = (id, label, val, attrs, set) => el('div', { class: 'field' }, el('label', { class: 'field__label', for: id }, label), el('input', { class: 'input', id, value: val, oninput: (e) => set(e.target.value), ...attrs }));
    const save = el('button', { class: 'btn btn--primary', type: 'submit' }, t('common.save'));
    const slot = el('div');
    root.append(
      el('section', { 'aria-labelledby': 'a-prof' }, el('div', { class: 'section-title' }, el('h2', { id: 'a-prof' }, t('account.profile'))),
        email ? el('p', { class: 'text-2' }, email) : null,
        el('form', { novalidate: true, onsubmit: async (e) => {
          e.preventDefault(); setBusy(save, true);
          const { error } = await updateProfile(profile.id, { full_name: name.trim() || null, phone: phone.trim() || null });
          setBusy(save, false);
          if (error) toast(t('error.generic.body'), { kind: 'error' }); else { toast(t('common.saved')); announce(t('common.saved')); }
        } }, f('a-name', t('account.name'), name, { autocomplete: 'name', maxlength: 120 }, (v) => { name = v; }), f('a-phone', t('account.phone'), phone, { autocomplete: 'tel', type: 'tel', inputmode: 'tel', maxlength: 32 }, (v) => { phone = v; }), save)),
      el('section', { 'aria-labelledby': 'a-lang' }, el('div', { class: 'section-title' }, el('h2', { id: 'a-lang' }, t('account.language'))),
        el('p', { class: 'text-2' }, t('account.language.hint')),
        el('div', { class: 'lang-switch', role: 'group', 'aria-label': t('app.language') }, ['en', 'es'].map((l) => el('button', { type: 'button', lang: l, 'aria-pressed': String(getLang() === l), onclick: async () => { await setLang(l); updateProfile(profile.id, { preferred_language: l }); } }, t(`app.language.${l}`))))),
      el('section', { 'aria-labelledby': 'a-note' }, el('div', { class: 'section-title' }, el('h2', { id: 'a-note' }, t('account.notifications'))), el('p', { class: 'text-2' }, t('account.notifications.soon'))),
      slot,
      el('ul', { class: 'list' }, [['/membership', t('membership.title')], ['/how-it-works', t('nav.howItWorks')], ['/resources', t('nav.resources')]].map(([h, l]) => el('li', null, el('a', { class: 'list-row', href: h }, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, l)), el('span', { class: 'list-row__chevron', 'aria-hidden': 'true' }))))),
      el('div', { class: 'stack-s' }, el('button', { class: 'btn btn--block', type: 'button', onclick: async () => { await signOut(); location.assign('/'); } }, t('nav.signout')),
        el('p', { class: 'text-3' }, `${t('account.delete')}: ${t('account.delete.soon')}`)));
    mountInstall(slot, { context: 'account' });
  }
  onLangChange(render);
  render();
}
