// /membership: honest "not available yet" page (D-019, ux-flows section 6).
// Memberships are modeled in the database, but nobody can subscribe: /api/membership-subscribe always answers 501.
// So this page shows the same coming-soon copy whatever app_flags.payments_enabled says, has no subscribe
// button, no price, no "Paid" or "Active" state, and never calls the Function.
import { initPage } from '../lib/app-shell.js';

// Signed-in users of any role. The nav set follows the profile role inside initPage. UX guard only.
await initPage({ titleKey: 'membership.title', nav: 'customer', guard: {} });
