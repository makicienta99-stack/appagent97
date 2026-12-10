import { initPage } from '../lib/app-shell.js';
import { $, el, clear, announce, skeletons, emptyState, errorState, avatar, ratingEl, bgBadge, openSheet } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';
import { rpc } from '../lib/api.js';
import { formatMoney, formatLanguages } from '../lib/format.js';

await initPage({ titleKey: 'search.title', nav: 'public' });

const SERVICES = ['standard', 'deep', 'moveout', 'str'];
const p = new URLSearchParams(location.search);
const state = { zip: p.get('zip') || '', service: p.get('service') || '', lang: p.get('lang') || '', bg: p.get('bg') === '1', sort: p.get('sort') === 'price' ? 'price' : 'rating' };
let lastTotal = null; let seq = 0;

const form = $('#search-form'); const input = $('#zip'); const field = $('#zip-field'); const err = $('#zip-err');
const countEl = $('#result-count'); const results = $('#results');
input.value = state.zip;

function zipError(msg) {
  field.classList.toggle('field--error', Boolean(msg));
  err.textContent = msg || '';
  if (msg) { input.setAttribute('aria-invalid', 'true'); input.focus(); } else input.removeAttribute('aria-invalid');
}
function syncUrl() {
  const q = new URLSearchParams();
  if (state.zip) q.set('zip', state.zip);
  if (state.service) q.set('service', state.service);
  if (state.lang) q.set('lang', state.lang);
  if (state.bg) q.set('bg', '1');
  if (state.sort !== 'rating') q.set('sort', state.sort);
  history.replaceState(null, '', `/search${q.toString() ? `?${q}` : ''}`);
}
const args = (limit, f = state) => ({ p_zip: f.zip, p_service_id: f.service || null, p_home_size: null, p_language: f.lang || null, p_bg_completed_only: f.bg, p_sort: f.sort, p_limit: limit, p_offset: 0 });
const hasFilters = () => Boolean(state.service || state.lang || state.bg || state.sort !== 'rating');

function card(c) {
  const price = formatMoney(c.from_price_cents);
  const hasRating = Number(c.rating_count) > 0;
  const label = [t('search.card.view', { name: c.display_name }), hasRating ? t('common.rating', { rating: Number(c.rating_avg).toFixed(1) }) : t('search.card.new'), t('search.card.from', { price })].join('. ');
  const href = `/cleaners/${encodeURIComponent(c.cleaner_id)}${state.zip ? `?zip=${state.zip}` : ''}`;
  return el('article', null, el('a', { class: 'card card--link cleaner-card', href, 'aria-label': label },
    el('div', { class: 'cleaner-card__head' }, avatar(c.display_name), el('div', null, el('h3', { class: 'card__title' }, c.display_name), hasRating ? ratingEl(c.rating_avg, c.rating_count) : el('span', { class: 'text-3' }, t('search.card.new')))),
    el('div', { class: 'badges' }, bgBadge(c.background_check_status)),
    (c.languages || []).length ? el('p', { class: 'card__meta' }, t('search.card.languages', { languages: formatLanguages(c.languages) })) : null,
    el('div', { class: 'card__footer' }, el('span', { class: 'price' }, t('search.card.from', { price })))));
}

async function run() {
  const mine = ++seq;
  clear(results); countEl.textContent = '';
  if (!state.zip) return;
  results.setAttribute('aria-busy', 'true');
  results.append(skeletons(3), el('p', { class: 'visually-hidden', role: 'status' }, t('search.loading')));
  const { data, error } = await rpc('search_cleaners', args(50), { context: 'search' });
  if (mine !== seq) return;
  results.setAttribute('aria-busy', 'false'); clear(results);
  if (error) {
    if (error.code === 'invalid_zip' || error.code === 'area_not_served') { zipError(t(error.key)); return; }
    results.append(errorState({ titleKey: 'search.error.title', bodyKey: 'search.error.body', onRetry: run }));
    return;
  }
  const rows = data || [];
  lastTotal = rows.length ? Number(rows[0].total_count) : 0;
  countEl.textContent = t('common.results', { count: lastTotal });
  if (!rows.length) {
    results.append(emptyState({ iconName: 'search', titleKey: 'search.empty.title', bodyKey: 'search.empty.body', cta: hasFilters() ? { label: t('search.empty.cta'), onClick: () => { Object.assign(state, { service: '', lang: '', bg: false, sort: 'rating' }); syncUrl(); run(); } } : null }));
    return;
  }
  results.append(el('div', { class: 'grid' }, rows.map(card)));
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const zip = input.value.trim();
  if (!/^\d{5}$/.test(zip)) { zipError(t('search.error.zip')); return; }
  zipError(''); state.zip = zip; syncUrl(); run();
});
input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 5); if (input.getAttribute('aria-invalid')) zipError(''); });
$('#refresh-btn').addEventListener('click', () => { if (state.zip) run(); });

// ---- filters sheet ----
function select(id, labelKey, options, value) {
  return el('div', { class: 'field' }, el('label', { class: 'field__label', for: id }, t(labelKey)),
    el('select', { class: 'select', id }, options.map(([v, label]) => el('option', { value: v, selected: v === value }, label))));
}
$('#filters-btn').addEventListener('click', () => {
  const draft = { ...state };
  const bg = el('input', { type: 'checkbox', id: 'f-bg', checked: draft.bg });
  const content = el('form', { novalidate: true, onsubmit: (e) => e.preventDefault() },
    select('f-service', 'search.field.service', [['', t('search.service.all')], ...SERVICES.map((s) => [s, t(`service.${s}`)])], draft.service),
    select('f-lang', 'search.field.language', [['', t('search.language.any')], ['en', t('app.language.en')], ['es', t('app.language.es')]], draft.lang),
    select('f-sort', 'search.field.sort', [['rating', t('search.sort.rating')], ['price', t('search.sort.price')]], draft.sort),
    el('label', { class: 'check', for: 'f-bg' }, bg, el('span', null, t('search.verified.only'))));
  const sheet = openSheet({ title: t('search.filters'), content, actions: [
    { label: t('search.filters.clear'), value: 'clear' },
    { label: t('common.done'), variant: 'primary', value: 'apply', autofocus: true },
  ] });
  const applyBtn = sheet.dialog.querySelector('.btn--primary');
  let previewSeq = 0;
  const read = () => ({ ...draft, service: $('#f-service').value, lang: $('#f-lang').value, sort: $('#f-sort').value, bg: bg.checked });
  const preview = async () => {
    if (!state.zip) return;
    const mine = ++previewSeq;
    const { data } = await rpc('search_cleaners', args(1, read()), { context: 'search' });
    if (mine === previewSeq && data) applyBtn.textContent = t('search.filters.apply', { count: data.length ? Number(data[0].total_count) : 0 });
  };
  content.addEventListener('change', preview);
  sheet.result.then((v) => {
    if (v === 'clear') Object.assign(state, { service: '', lang: '', bg: false, sort: 'rating' });
    else if (v === 'apply' || v === t('search.filters.apply', { count: 0 })) Object.assign(state, read());
    else if (applyBtn.textContent !== t('common.done')) Object.assign(state, read());
    if (v === 'cancel') return;
    syncUrl(); run();
  });
});

onLangChange(() => { if (state.zip && lastTotal != null) run(); });
if (state.zip) { if (!/^\d{5}$/.test(state.zip)) { zipError(t('search.error.zip')); } else run(); }
else announce(t('search.error.zip'), 'polite');
