import { initPage } from '../lib/app-shell.js';
import { $, icon } from '../lib/dom.js';

await initPage({ titleKey: 'offline.title', nav: 'public', auth: false });
$('#offline-icon').append(icon('help'));
$('#retry').addEventListener('click', () => { location.reload(); });
window.addEventListener('online', () => { location.assign('/'); });
