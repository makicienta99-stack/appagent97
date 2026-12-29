// /welcome: a signed-in customer who has not chosen an account type picks one (Google users land here).
// Owner: supabase-auth-engineer. The choice is made once, on the server, by choose_account_type() (D-019 item 5).
import { initPage } from '../lib/app-shell.js';
import { checkAccess, nextFromUrl } from '../lib/guard.js';
import { clearProfileCache, getMyProfile } from '../lib/session.js';
import { rpc } from '../lib/api.js';
import { $, setBusy } from '../lib/dom.js';
import { t } from '../lib/i18n.js';
import { showFormAlert, clearAllErrors } from '../lib/auth-form.js';

const access = await checkAccess({ accountType: false });   // signed in, nothing else required
if (access.status === 'signin') { location.replace(access.to); }
else if (access.status === 'error') { location.replace('/offline'); }
else {
  const profile = access.profile;
  const next = nextFromUrl('');
  // Not a customer, or already chosen: nothing to do here.
  if (profile.role !== 'customer' || profile.account_type_chosen_at) {
    location.replace(next || (profile.role === 'admin' ? '/admin' : '/dashboard'));
  } else {
    await initPage({ titleKey: 'welcome.title', nav: 'public' });
    const form = $('#welcome-form');
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAllErrors(form);
      if (busy) return;
      const choice = form.querySelector('input[name="role"]:checked')?.value === 'cleaner' ? 'cleaner' : 'customer';
      busy = true; setBusy($('#welcome-submit'), true);
      const { error } = await rpc('choose_account_type', { p_type: choice });
      busy = false; setBusy($('#welcome-submit'), false);
      clearProfileCache();
      if (error && error.code !== 'not_allowed') { showFormAlert(form, t(error.key)); return; }
      // not_allowed here means a choice was already made (another tab): carry on with the stored one.
      let fresh = null;
      try { fresh = await getMyProfile(); } catch { /* fall through to the default */ }
      if (fresh && fresh.role === 'cleaner') location.replace(next || '/onboarding');
      else location.replace(next || '/dashboard');
    });
  }
}
