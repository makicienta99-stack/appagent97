import { initPage } from '../lib/app-shell.js';
import { $, icon } from '../lib/dom.js';

await initPage({ titleKey: 'notfound.title', nav: 'public', auth: false });
$('#nf-icon').append(icon('search'));
