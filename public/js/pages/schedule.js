import { initPage } from '../lib/app-shell.js';
import { renderSchedule } from '../cleaner/schedule-view.js';

const ctx = await initPage({ titleKey: 'nav.schedule', nav: 'cleaner', guard: { roles: ['cleaner'] } });
if (ctx) await renderSchedule(document.getElementById('main'), ctx);
