import { initPage } from '../lib/app-shell.js';
import { renderJobs } from '../cleaner/jobs-view.js';

const ctx = await initPage({ titleKey: 'nav.jobs', nav: 'cleaner', guard: { roles: ['cleaner'] } });
if (ctx) await renderJobs(document.getElementById('main'), ctx);
