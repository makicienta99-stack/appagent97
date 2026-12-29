// App shell: topbar, side nav, tab bar, offline banner, language switch, Help link, service worker, install hints.
// initPage() works with pre-authored shell markup (no layout shift) and builds any missing piece.
import { initI18n, t, getLang, setLang, onLangChange, hasStoredLang, applyI18n } from './i18n.js';
import { $, el, icon, toast, announce } from './dom.js';
import { getFlags, DEFAULT_FLAGS, updateProfile } from './api.js';
import { getMyProfile } from './session.js';
import { requirePage } from './guard.js';

// ---------- navigation sets ----------
const NAV = {
  out: [['/', 'nav.home', 'home'], ['/search', 'nav.search', 'search'], ['/signin', 'nav.signin', 'login']],
  customer: [['/', 'nav.home', 'home'], ['/search', 'nav.search', 'search'], ['/bookings', 'nav.bookings', 'calendar'], ['/account', 'nav.account', 'user']],
  cleaner: [['/dashboard', 'cleaner.dash.title', 'home'], ['/jobs', 'nav.jobs', 'briefcase'], ['/schedule', 'nav.schedule', 'clock'], ['/earnings', 'nav.earnings', 'dollar'], ['/account', 'nav.account', 'user']],
  admin: [['/admin', 'admin.title', 'shield'], ['/', 'nav.home', 'home'], ['/account', 'nav.account', 'user']],
};
const SIDE_EXTRA = [['/how-it-works', 'nav.howItWorks', 'help'], ['/resources', 'nav.resources', 'inbox']];
const ALIASES = { '/search': ['/cleaners', '/book'], '/dashboard': ['/dashboard'], '/jobs': ['/jobs'] };

let state = { profile: null, nav: 'public', titleKey: null };

function navKind(profile, nav) {
  if (nav === 'admin' || profile?.role === 'admin') return 'admin';
  if (nav === 'cleaner' || profile?.role === 'cleaner') return profile ? 'cleaner' : 'out';
  return profile ? 'customer' : 'out';
}

function isCurrent(href) {
  const p = location.pathname.replace(/\/$/, '') || '/';
  if (href === '/') return p === '/';
  if (p === href || p.startsWith(`${href}/`)) return true;
  return (ALIASES[href] || []).some((a) => p === a || p.startsWith(`${a}/`));
}

function navHref(href) {
  if (href !== '/signin') return href;
  return `/signin?next=${encodeURIComponent(location.pathname + location.search)}`;
}

function renderNav() {
  const kind = navKind(state.profile, state.nav);
  const items = NAV[kind];
  const tab = $('.tabbar'); const side = $('.sidenav');
  if (tab) {
    tab.hidden = false;
    tab.setAttribute('aria-label', t('nav.main'));
    tab.replaceChildren(...items.map(([href, key, ic]) => el('a', { class: 'tabbar__item', href: navHref(href), 'aria-current': isCurrent(href) ? 'page' : null }, icon(ic), t(key))));
  }
  if (side) {
    side.hidden = false;
    side.setAttribute('aria-label', t('nav.main'));
    side.replaceChildren(...[...items, ...SIDE_EXTRA].map(([href, key, ic]) => el('a', { class: 'sidenav__item', href: navHref(href), 'aria-current': isCurrent(href) ? 'page' : null }, icon(ic), ' ', t(key))));
  }
}

// ---------- chrome (skip link, topbar, banner, footer) ----------
function ensureShell() {
  let main = $('main');
  let shell = $('.app-shell');
  if (!shell) { shell = el('div', { class: 'app-shell' }); main.before(shell); shell.append(main); }
  main.classList.add('app-main'); main.id = 'main'; main.tabIndex = -1;
  if (!$('.skip-link')) document.body.prepend(el('a', { class: 'skip-link', href: '#main' }, t('app.skip')));
  if (!$('.banner--offline')) shell.prepend(el('div', { class: 'banner banner--offline', role: 'status', hidden: true }, t('offline.banner')));
  if (!$('.topbar')) $('.banner--offline').after(el('header', { class: 'topbar glass' }, el('a', { class: 'topbar__brand', href: '/' }, t('app.name')), el('div', { class: 'topbar__actions' })));
  if (!$('.sidenav')) $('.topbar').after(el('nav', { class: 'sidenav glass' }));
  if (!$('.tabbar')) shell.append(el('nav', { class: 'tabbar glass' }));
  if (!$('.toast-region')) document.body.append(el('div', { class: 'toast-region', 'aria-live': 'polite' }));
  if (!$('.app-footer', main)) main.append(el('footer', { class: 'app-footer text-3 stack-s' }, el('p', { class: 'row' }, el('a', { class: 'btn btn--ghost btn--small', href: '/how-it-works' }, t('nav.howItWorks')), el('a', { class: 'btn btn--ghost btn--small', href: '/resources' }, t('nav.resources'))), el('p', null, t('footer.rights', { year: new Date().getFullYear() }))));
}

function renderChrome() {
  const actions = $('.topbar__actions');
  if (actions) {
    const lang = getLang();
    const sw = el('div', { class: 'lang-switch', role: 'group', 'aria-label': t('app.language') },
      ...['en', 'es'].map((l) => el('button', { type: 'button', lang: l, 'aria-pressed': String(lang === l), 'aria-label': `${l.toUpperCase()} \u2013 ${t(`app.language.${l}`)}`, onclick: () => changeLang(l) }, l.toUpperCase())));
    actions.replaceChildren(el('a', { class: 'btn btn--ghost btn--icon', href: '/how-it-works#faq', 'aria-label': t('app.help.label'), title: t('app.help') }, icon('help')), sw);
  }
  const brand = $('.topbar__brand'); if (brand) brand.textContent = t('app.name');
  const banner = $('.banner--offline'); if (banner) banner.textContent = t('offline.banner');
  const skip = $('.skip-link'); if (skip) skip.textContent = t('app.skip');
  const foot = $('.app-footer');
  if (foot) { const [links, rights] = foot.children; const a = links.querySelectorAll('a'); a[0].textContent = t('nav.howItWorks'); a[1].textContent = t('nav.resources'); rights.textContent = t('footer.rights', { year: new Date().getFullYear() }); }
  renderNav();
  setTitle();
}

async function changeLang(l) {
  await setLang(l);
  if (state.profile) updateProfile(state.profile.id, { preferred_language: l });
}

function setTitle() {
  document.title = state.titleKey ? `${t(state.titleKey)} · ${t('app.name')}` : t('app.name');
}

// ---------- connectivity ----------
function bindConnectivity() {
  const banner = () => $('.banner--offline');
  const sync = () => { const b = banner(); if (b) b.hidden = navigator.onLine; };
  window.addEventListener('offline', () => { sync(); });
  window.addEventListener('online', () => { sync(); announce(t('offline.back')); });
  sync();
}

// ---------- service worker + update toast ----------
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    let asked = false;
    const offer = (worker) => toast(t('update.available'), { actionLabel: t('update.cta'), duration: 60000, onAction: () => { asked = true; worker.postMessage('SKIP_WAITING'); } });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked && !reloaded) { reloaded = true; location.reload(); } });
  } catch { /* offline support is progressive enhancement */ }
}

// ---------- install hints ----------
const DISMISS_KEY = 'cc.install.dismissed';
const DISMISS_MS = 30 * 24 * 3600 * 1000;
let deferredPrompt = null;
const installListeners = new Set();
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function dismissedRecently() { try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < DISMISS_MS; } catch { return false; } }
function visitCount() { try { return Number(localStorage.getItem('cc.visits') || 0); } catch { return 0; } }

function trackVisit() {
  try {
    if (!sessionStorage.getItem('cc.visit')) { sessionStorage.setItem('cc.visit', '1'); localStorage.setItem('cc.visits', String(visitCount() + 1)); }
  } catch { /* storage blocked */ }
}

function bindInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; installListeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; installListeners.forEach((f) => f()); announce(t('install.installed')); });
}

/** Fills `container` with the install hint when it applies (never blocking, dismissible, remembered 30 days). context: 'home' | 'booked' | 'account'. */
export function mountInstall(container, { context = 'home' } = {}) {
  const render = () => {
    container.replaceChildren();
    if (isStandalone() || dismissedRecently()) return;
    const dismiss = el('button', { class: 'btn btn--ghost btn--small', type: 'button', onclick: () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ } container.replaceChildren(); } }, t('install.dismiss'));
    if (isIOS()) {
      container.append(el('aside', { class: 'banner banner--install', 'aria-label': t('install.title') },
        el('div', { class: 'banner__text stack-s' }, el('strong', null, t('install.title')),
          el('p', { class: 'row' }, icon('share', { size: 20 }), el('span', null, t('install.ios'))), el('div', { class: 'row' }, dismiss))));
    } else if (deferredPrompt && (context === 'booked' || context === 'account' || visitCount() >= 2)) {
      const install = el('button', { class: 'btn btn--primary btn--small', type: 'button', onclick: async () => {
        const p = deferredPrompt; deferredPrompt = null; if (!p) return;
        p.prompt(); await p.userChoice; render();
      } }, t('install.cta'));
      container.append(el('aside', { class: 'banner banner--install', 'aria-label': t('install.title') },
        el('div', { class: 'banner__text stack-s' }, el('strong', null, t('install.title')), el('p', null, t('install.android')), el('div', { class: 'row' }, install, dismiss))));
    }
  };
  render();
  installListeners.add(render);
  onLangChange(render);
}

// ---------- entry point ----------
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

/**
 * initPage({ titleKey, nav: 'customer'|'cleaner'|'public'|'admin', guard, auth })
 *  guard: options for requirePage() (UX only; the DB enforces). With a guard, initPage resolves to null while a redirect is in progress: stop.
 *  auth: false skips the session and flag reads (offline and 404 pages).
 */
export async function initPage({ titleKey = null, nav = 'public', guard = null, auth = true } = {}) {
  await initI18n();
  state = { profile: null, nav, titleKey };
  ensureShell();
  renderChrome();
  bindConnectivity(); bindInstall(); trackVisit(); registerSW();
  let profile = null; let flags = { ...DEFAULT_FLAGS };
  if (auth) {
    if (guard) {
      profile = await requirePage(guard);
      if (!profile) return null; // redirect in progress: the caller stops
      flags = await getFlags();
    } else {
      [profile, flags] = await Promise.all([withTimeout(getMyProfile().catch(() => null), 4000), getFlags()]);
    }
  }
  state.profile = profile || null;
  if (profile && !hasStoredLang() && profile.preferred_language && profile.preferred_language !== getLang()) await setLang(profile.preferred_language, { persist: false });
  renderChrome();
  onLangChange(() => renderChrome());
  applyI18n(document);
  return { profile: profile || null, flags, main: $('#main') };
}

