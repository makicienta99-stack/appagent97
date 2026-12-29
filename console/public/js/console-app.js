// Agent Console entry (bundled by console/scripts/build-web.mjs to /dist/console-app.js). Routes:
//   /  /agents  /agents/:name  /proposals  /proposals/:id  /auth/callback
// Access order (D-016/D-017): signed in -> super_admin (UX hint) -> aal2 (TOTP) -> console. The Functions enforce
// the same on every request; this file only decides which screen to show.
import { initI18n, applyI18n, t } from './console/i18n.js';
import { $, announce } from './console/dom.js';
import { supabase, authState, signOut } from './console/auth.js';
import { setAuthLostHandler } from './console/api.js';
import { startIdle, stopIdle } from './console/idle.js';
import { renderSignIn, renderNoAccess, renderEnroll, renderVerify } from './console/views/signin.js';
import { renderAgents, renderAgent } from './console/views/agents.js';
import { renderProposals, renderProposal } from './console/views/proposals.js';

const main = $('#main');
const nav = $('#cc-nav');
let ready = false;
// When the nav scrolls sideways (narrow screen, large text), Chrome does not scroll a partly hidden button into view
// on focus, so its focus ring is clipped. Scroll it in; the nav's scroll-padding keeps the whole ring visible (WCAG 2.4.11).
nav.addEventListener('focusin', (e) => {
  if (nav.scrollWidth > nav.clientWidth && e.target instanceof HTMLElement) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});

function setNav(visible) {
  nav.hidden = !visible;
  for (const a of nav.querySelectorAll('a[data-route]')) {
    const active = location.pathname === a.getAttribute('href') || location.pathname.startsWith(`${a.getAttribute('href')}/`);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

export function parseRoute(pathname) {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
  if (!parts.length) return { view: 'agents' };
  if (parts[0] === 'agents' && parts.length === 1) return { view: 'agents' };
  if (parts[0] === 'agents' && parts.length === 2 && /^[a-z0-9-]{1,64}$/.test(parts[1])) return { view: 'agent', name: parts[1] };
  if (parts[0] === 'proposals' && parts.length === 1) return { view: 'proposals' };
  if (parts[0] === 'proposals' && parts.length === 2 && /^p_[a-f0-9]{12,40}$/.test(parts[1])) return { view: 'proposal', id: parts[1] };
  if (parts[0] === 'auth' && parts[1] === 'callback') return { view: 'callback' };
  return { view: 'agents' };
}

function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path);
  route();
}

async function route() {
  if (!ready) return gate();
  setNav(true);
  const r = parseRoute(location.pathname);
  const ctx = { navigate };
  window.scrollTo(0, 0);
  if (r.view === 'agent') await renderAgent(main, r.name, ctx);
  else if (r.view === 'proposals') await renderProposals(main, ctx);
  else if (r.view === 'proposal') await renderProposal(main, r.id, ctx);
  else await renderAgents(main, ctx);
  const h1 = main.querySelector('h1');
  document.title = h1 ? `${h1.textContent} · ${t('console.name')}` : t('console.name');
  announce(document.title);
}

async function gate({ expired = false } = {}) {
  ready = false;
  setNav(false);
  const s = await authState();
  const after = () => gate();
  if (s.state === 'signed_out') { stopIdle(); renderSignIn(main, { onSignedIn: after, expired }); document.title = t('console.signin.title'); return; }
  if (s.state === 'no_access') { stopIdle(); renderNoAccess(main, { onSignedOut: after }); return; }
  if (s.state === 'enroll') { renderEnroll(main, { onVerified: after, onSignedOut: after }); return; }
  if (s.state === 'verify') { renderVerify(main, { factorId: s.factorId, onVerified: after }); return; }
  if (s.state === 'error') {
    main.replaceChildren();
    const p = document.createElement('p');
    p.className = 'banner banner--error';
    p.setAttribute('role', 'alert');
    p.textContent = t('console.error.generic');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = t('console.signin.cta');
    b.addEventListener('click', () => gate());
    main.append(p, b);
    return;
  }
  ready = true;
  startIdle(async () => { await signOut(); gate({ expired: true }); });
  if (location.pathname.startsWith('/auth/callback')) history.replaceState({}, '', '/agents');
  route();
}

async function boot() {
  await initI18n();
  applyI18n();
  setAuthLostHandler(async (why) => {
    if (!ready) return;
    if (why === 'signed_out') await signOut();
    gate({ expired: why === 'signed_out' });
  });
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && ready) { stopIdle(); gate(); }
  });
  // Same-origin links marked data-route are handled here (no full reload).
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-route]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    e.preventDefault();
    navigate(url.pathname);
  });
  window.addEventListener('popstate', () => route());
  $('#cc-signout').addEventListener('click', async () => { stopIdle(); await signOut(); gate(); });
  const offline = $('#cc-offline');
  const net = () => { offline.hidden = navigator.onLine; };
  window.addEventListener('online', net);
  window.addEventListener('offline', net);
  net();
  // Skip link: .skip-link CSS shows it on focus; no class toggling needed.
  const skip = $('#cc-skip');
  skip.addEventListener('click', (e) => { e.preventDefault(); main.setAttribute('tabindex', '-1'); main.focus(); });
  await gate();
}

boot();
