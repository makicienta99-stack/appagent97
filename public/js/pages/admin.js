// /admin: the admin dashboard (owner: supabase-auth-engineer). Needs role `admin` and an aal2 session.
// This page is UX only. Every list and the one write are admin_* RPCs whose first statement is
// private.assert_admin() (role + aal2 + audit), so a forged page or a stolen aal1 token gets nothing (D-019 item 6).
// super_admin is a different account for the Agent Console and is refused here too.
import { initPage } from '../lib/app-shell.js';
import { checkAccess } from '../lib/guard.js';
import { $, el, errorState, focusHeading } from '../lib/dom.js';
import { t } from '../lib/i18n.js';

await initPage({ titleKey: 'admin.title', nav: 'public' });

const VIEWS = ['overview', 'users', 'cleaners', 'bookings', 'fees'];
const loaders = {
  overview: () => import('../admin/overview.js'),
  users: () => import('../admin/users.js'),
  cleaners: () => import('../admin/cleaners.js'),
  bookings: () => import('../admin/bookings.js'),
  fees: () => import('../admin/fees.js'),
};

const access = await checkAccess({ roles: ['admin'], aal2: true, accountType: false });

if (access.status === 'signin' || access.status === 'security') {
  location.replace(access.to);
} else if (access.status === 'error') {
  $('#admin-denied').replaceChildren(errorState({ onRetry: () => location.reload() }));
  $('#admin-denied').hidden = false;
} else if (access.status !== 'ok') {                       // denied: a customer, a cleaner or a super_admin
  $('#admin-denied').replaceChildren(el('div', { class: 'empty', role: 'alert' },
    el('h2', { class: 'empty__title' }, t('admin.denied.title')), el('p', null, t('admin.denied.body')),
    el('a', { class: 'btn btn--primary', href: '/dashboard' }, t('nav.dashboard'))));
  $('#admin-denied').hidden = false;
} else {
  $('#admin-body').hidden = false;
  const tabs = $('#admin-tabs');
  const panel = $('#admin-panel');
  const current = () => { const v = new URLSearchParams(location.search).get('view'); return VIEWS.includes(v) ? v : 'overview'; };

  const drawTabs = (view) => {
    tabs.setAttribute('role', 'tablist');
    tabs.replaceChildren(...VIEWS.map((v) => el('button', {
      class: 'tab', type: 'button', role: 'tab', id: `tab-${v}`, 'aria-controls': 'admin-panel',
      'aria-selected': String(v === view), tabindex: v === view ? '0' : '-1',
      onclick: () => navigate(v),
      onkeydown: (e) => {
        const i = VIEWS.indexOf(v);
        const j = e.key === 'ArrowRight' ? (i + 1) % VIEWS.length : e.key === 'ArrowLeft' ? (i + VIEWS.length - 1) % VIEWS.length : e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : -1;
        if (j < 0) return;
        e.preventDefault(); navigate(VIEWS[j], true);
      },
    }, t(`admin.nav.${v}`))));
  };

  async function show(view, focusTab = false) {
    drawTabs(view);
    if (focusTab) $(`#tab-${view}`).focus();
    panel.setAttribute('aria-labelledby', `tab-${view}`);
    try {
      const mod = await loaders[view]();
      await mod.render(panel, { navigate });
    } catch {
      panel.replaceChildren(errorState({ onRetry: () => show(view) }));
    }
  }

  function navigate(view, focusTab = false) {
    if (view !== current() || focusTab) history.pushState(null, '', view === 'overview' ? '/admin' : `/admin?view=${view}`);
    show(view, focusTab);
  }

  window.addEventListener('popstate', () => show(current()));
  await show(current());
  void focusHeading;
}
