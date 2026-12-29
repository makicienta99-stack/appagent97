import { initPage } from '../lib/app-shell.js';
import { $, el, clear, skeletons, errorState, avatar, ratingEl, bgBadge, pathId } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';
import { select, rpc } from '../lib/api.js';
import { formatMoney, formatDate, formatLanguages, formatDateTime, todayISO } from '../lib/format.js';

await initPage({ titleKey: 'cleaner.profile.title', nav: 'public' });
const root = $('#root');
const id = pathId(1);
const zip = new URLSearchParams(location.search).get('zip') || '';
let cleaner = null; let reviews = []; let next = null; let reviewLimit = 5; let hasMore = false;

function notFound() {
  clear(root); root.setAttribute('aria-busy', 'false');
  root.append(el('div', { class: 'empty' }, el('h1', { class: 'empty__title' }, t('cleaner.notfound.title')), el('p', null, t('cleaner.notfound.body')), el('a', { class: 'btn btn--primary', href: '/search' }, t('cleaner.notfound.cta'))));
}

function reviewEl(r) {
  const stars = el('span', { class: 'rating__stars' });
  stars.style.setProperty('--pct', `${r.rating / 5 * 100}%`);
  return el('article', { class: 'review' }, el('span', { class: 'rating', role: 'img', 'aria-label': t('review.star', { count: r.rating }) }, stars), ' ', el('span', { class: 'text-3' }, formatDateTime(r.created_at)), r.body ? el('p', null, r.body) : null);
}

function render() {
  clear(root); root.setAttribute('aria-busy', 'false');
  const c = cleaner;
  document.title = `${c.display_name} · ${t('app.name')}`;
  const services = (c.cleaner_services || []).filter((s) => s.is_active).sort((a, b) => a.service_id.localeCompare(b.service_id) || a.home_size - b.home_size);
  const zips = (c.cleaner_zips || []).map((z) => z.zip).sort();
  const hasRating = Number(c.rating_count) > 0;
  root.append(
    el('header', { class: 'cleaner-card__head' }, avatar(c.display_name, true), el('div', null, el('h1', null, c.display_name), hasRating ? ratingEl(c.rating_avg, c.rating_count) : el('span', { class: 'text-3' }, t('search.card.new')))),
    el('div', { class: 'badges' }, bgBadge(c.background_check_status), ...(c.languages || []).length ? [el('span', { class: 'badge badge--info' }, formatLanguages(c.languages))] : []),
    el('p', { class: 'text-3' }, t('cleaner.badge.bg.explain')),
    el('section', { 'aria-labelledby': 'c-about' }, el('div', { class: 'section-title' }, el('h2', { id: 'c-about' }, t('cleaner.about', { name: c.display_name }))),
      c.bio ? el('p', null, c.bio) : null, Number(c.years_experience) > 0 ? el('p', { class: 'text-2' }, t('cleaner.experience', { years: c.years_experience })) : null),
    el('section', { 'aria-labelledby': 'c-svc' }, el('div', { class: 'section-title' }, el('h2', { id: 'c-svc' }, t('cleaner.services'))),
      services.length ? el('ul', { class: 'list' }, services.map((s) => el('li', { class: 'list-row' }, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, t(`service.${s.service_id}`)), el('span', { class: 'list-row__sub' }, t(`service.size.${s.home_size}`))), el('span', { class: 'price' }, formatMoney(s.price_cents))))) : el('p', { class: 'text-2' }, t('cleaner.services.empty'))),
    el('section', { 'aria-labelledby': 'c-area' }, el('div', { class: 'section-title' }, el('h2', { id: 'c-area' }, t('cleaner.area'))), el('p', null, zips.join(', '))),
    el('section', { 'aria-labelledby': 'c-av' }, el('div', { class: 'section-title' }, el('h2', { id: 'c-av' }, t('cleaner.availability'))),
      el('p', null, next === undefined ? '' : next ? t('cleaner.availability.next', { date: `${formatDate(next.service_date)}, ${t(`book.time.window.${next.time_window}`)}` }) : t('cleaner.availability.none'))),
    el('section', { 'aria-labelledby': 'c-rev' }, el('div', { class: 'section-title' }, el('h2', { id: 'c-rev' }, t('cleaner.reviews'))),
      reviews.length ? reviews.map(reviewEl) : el('p', { class: 'text-2' }, t('cleaner.reviews.empty')),
      hasMore ? el('button', { class: 'btn', type: 'button', onclick: async () => { reviewLimit += 10; await loadReviews(); render(); } }, t('cleaner.reviews.more')) : null),
    el('div', { class: 'sticky-cta' }, el('a', { class: 'btn btn--primary btn--block', href: `/book/${encodeURIComponent(c.id)}${zip ? `?zip=${zip}` : ''}` }, t('cleaner.cta.book', { name: c.display_name }))));
}

async function loadReviews() {
  const r = await select('reviews', { columns: 'rating, body, created_at', eq: { cleaner_id: id }, order: { column: 'created_at', ascending: false }, limit: reviewLimit + 1 });
  const rows = r.data || [];
  hasMore = rows.length > reviewLimit; reviews = rows.slice(0, reviewLimit);
}

async function load() {
  clear(root); root.setAttribute('aria-busy', 'true'); root.append(skeletons(3));
  const { data, error } = await select('cleaner_profiles', { columns: 'id, display_name, bio, years_experience, languages, rating_avg, rating_count, background_check_status, cleaner_services(service_id, home_size, price_cents, is_active), cleaner_zips(zip)', eq: { id }, maybeSingle: true });
  if (error) { clear(root); root.append(errorState({ onRetry: load })); return; }
  if (!data) { notFound(); return; }
  cleaner = data;
  const av = await rpc('get_cleaner_availability', { p_cleaner_id: id, p_from: todayISO(), p_days: 14 });
  next = av.error ? undefined : (av.data || []).find((r) => r.available) || null;
  await loadReviews();
  render();
}
onLangChange(() => { if (cleaner) render(); });
await load();
