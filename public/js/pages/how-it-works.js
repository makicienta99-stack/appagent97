import { initPage } from '../lib/app-shell.js';

await initPage({ titleKey: 'how.title', nav: 'public' });
// Static content: strings come from data-i18n. The FAQ opens when the page is reached through the Help link (#faq).
if (location.hash === '#faq') document.getElementById('faq')?.scrollIntoView();
