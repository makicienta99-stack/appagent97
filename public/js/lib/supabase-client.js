// The one browser Supabase client (owner: supabase-auth-engineer). Public values only: the project URL and the
// publishable key come from the generated js/config.js (scripts/build-web.mjs). There is no secret key in the browser.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    storageKey: 'cc.auth',
    autoRefreshToken: true,
    // The code in the URL is exchanged only on /auth/callback (pages/auth-callback.js), never implicitly on other pages.
    detectSessionInUrl: false,
  },
});
