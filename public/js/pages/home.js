import { initPage, mountInstall } from '../lib/app-shell.js';
import { $ } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';

await initPage({ titleKey: null, nav: 'public' });
document.title = `${t('home.title')} · ${t('app.name')}`;
onLangChange(() => { document.title = `${t('home.title')} · ${t('app.name')}`; });
mountInstall($('#install-slot'), { context: 'home' });

const form = $('#zip-form');
const input = $('#zip');
const field = $('#zip-field');
const err = $('#zip-err');

function showError(message) {
  field.classList.toggle('field--error', Boolean(message));
  err.textContent = message || '';
  if (message) { input.setAttribute('aria-invalid', 'true'); input.focus(); } else input.removeAttribute('aria-invalid');
}

input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 5); if (input.getAttribute('aria-invalid')) showError(''); });
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const zip = input.value.trim();
  if (!/^\d{5}$/.test(zip)) { showError(t('search.error.zip')); return; }
  location.assign(`/search?zip=${encodeURIComponent(zip)}`);
});
