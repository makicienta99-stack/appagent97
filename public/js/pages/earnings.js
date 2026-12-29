import { initPage } from '../lib/app-shell.js';
import { renderEarnings } from '../cleaner/earnings-view.js';

const ctx = await initPage({ titleKey: 'nav.earnings', nav: 'cleaner', guard: { roles: ['cleaner'] } });
if (ctx) await renderEarnings(document.getElementById('main'), ctx);
