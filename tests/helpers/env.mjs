// Environment for the end-to-end suite. Credentials come ONLY from the environment, never from files.
const e = process.env;

export const BASE_URL = (e.E2E_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
export const CONSOLE_URL = (e.E2E_CONSOLE_URL || 'http://127.0.0.1:4174').replace(/\/$/, '');
/** True when the suite should start its own static servers (no E2E_BASE_URL / E2E_CONSOLE_URL given). */
export const OWN_SITE_SERVER = !e.E2E_BASE_URL;
export const OWN_CONSOLE_SERVER = !e.E2E_CONSOLE_URL;

const pair = (u, p) => (e[u] && e[p] ? { email: e[u], password: e[p] } : null);
export const ACCOUNTS = {
  customer: pair('E2E_CUSTOMER_EMAIL', 'E2E_CUSTOMER_PASSWORD'),
  cleaner: pair('E2E_CLEANER_EMAIL', 'E2E_CLEANER_PASSWORD'),
  // The customer-site admin needs a TOTP secret to reach aal2 (base32), set by the leader for a TEST project only.
  admin: pair('E2E_ADMIN_EMAIL', 'E2E_ADMIN_PASSWORD') && e.E2E_ADMIN_TOTP_SECRET
    ? { ...pair('E2E_ADMIN_EMAIL', 'E2E_ADMIN_PASSWORD'), totpSecret: e.E2E_ADMIN_TOTP_SECRET } : null,
  console: pair('E2E_CONSOLE_EMAIL', 'E2E_CONSOLE_PASSWORD') && e.E2E_CONSOLE_TOTP_SECRET
    ? { ...pair('E2E_CONSOLE_EMAIL', 'E2E_CONSOLE_PASSWORD'), totpSecret: e.E2E_CONSOLE_TOTP_SECRET } : null,
};
/** A ZIP that the seed data serves (local stack seed.sql). */
export const SEEDED_ZIP = e.E2E_ZIP || '33101';

export const missing = (role) => ({
  customer: 'E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD',
  cleaner: 'E2E_CLEANER_EMAIL / E2E_CLEANER_PASSWORD',
  admin: 'E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD / E2E_ADMIN_TOTP_SECRET',
  console: 'E2E_CONSOLE_EMAIL / E2E_CONSOLE_PASSWORD / E2E_CONSOLE_TOTP_SECRET',
}[role]);
