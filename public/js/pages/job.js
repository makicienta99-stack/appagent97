import { initPage } from '../lib/app-shell.js';
import { renderJob } from '../cleaner/job-view.js';

const ctx = await initPage({ titleKey: 'cleaner.request.title', nav: 'cleaner', guard: { roles: ['cleaner'] } });
if (ctx) await renderJob(document.getElementById('main'), ctx);
