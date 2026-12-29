import { initPage } from '../lib/app-shell.js';
import { renderOnboarding } from '../cleaner/onboarding-view.js';

const ctx = await initPage({ titleKey: 'cleaner.onboarding.title', nav: 'cleaner', guard: { roles: ['cleaner'] } });
if (ctx) await renderOnboarding(document.getElementById('main'), ctx);
