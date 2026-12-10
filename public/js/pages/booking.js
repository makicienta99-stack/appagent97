import { initPage } from '../lib/app-shell.js';
import { $, el, clear, announce, skeletons, errorState, statusPill, pathId, openSheet, toast } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';
import { select, rpc } from '../lib/api.js';
import { formatMoney, formatWindow, formatDateTime } from '../lib/format.js';

const ctx = await initPage({ titleKey: 'bookings.detail.title', nav: 'customer', guard: { roles: ['customer'] } });
if (ctx) {
  const root = $('#root'); const id = pathId(1);
  let b = null; let reviewed = false;

  const line = (l, v, strong) => el('div', { class: 'row row--between' }, el(strong ? 'strong' : 'span', null, l), el(strong ? 'strong' : 'span', null, v));

  function render() {
    clear(root); root.setAttribute('aria-busy', 'false');
    const name = b.cleaner_profiles?.display_name || '';
    const addr = b.booking_addresses;
    const open = b.status === 'requested' || b.status === 'accepted';
    const events = (b.booking_events || []).slice().sort((x, y) => x.created_at.localeCompare(y.created_at));
    root.append(
      el('div', { class: 'row row--between' }, el('p', { class: 'text-2' }, t('bookings.detail.reference', { id: b.id.slice(0, 8) })), statusPill(b.status)),
      el('div', { class: 'card stack-s' },
        line(t('book.review.cleaner'), name), line(t(`service.${b.service_id}`), t(`service.size.${b.home_size}`)), line(t('book.review.when'), formatWindow(b.service_date, b.time_window)),
        addr ? line(t('book.review.where'), `${addr.address_line}${addr.unit ? `, ${addr.unit}` : ''}, ${addr.city} ${addr.zip}`) : null),
      el('div', { class: 'card stack-s' }, line(t('book.review.serviceprice'), formatMoney(b.price_cents)), line(t('book.review.bookingfeePercent', { percent: b.booking_fee_bps / 100 }), formatMoney(b.booking_fee_cents)), line(t('book.review.total'), formatMoney(b.total_cents), true),
        el('p', { class: 'text-3' }, t('book.review.paymentsSoon'))),
      b.status === 'declined' || b.status === 'expired' ? el('div', { class: 'banner' }, el('span', { class: 'banner__text' }, t(`status.${b.status}.help`)), el('a', { class: 'btn btn--primary btn--small', href: '/search' }, t('nav.search'))) : null,
      events.length ? el('ol', { class: 'stack-s' }, events.map((e) => el('li', null, `${t(`status.${e.to_status}`)} · ${formatDateTime(e.created_at)}`))) : null,
      el('div', { class: 'stack-s' },
        b.status === 'completed' ? (reviewed ? el('p', { class: 'text-2' }, t('review.already')) : el('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: reviewSheet }, t('bookings.detail.review', { name }))) : null,
        open ? el('button', { class: 'btn btn--destructive btn--block', type: 'button', disabled: !navigator.onLine, onclick: cancelSheet }, t('bookings.detail.cancel')) : null));
  }

  async function cancelSheet() {
    const late = new Date(b.starts_at).getTime() - Date.now() < 24 * 3600 * 1000;
    const s = openSheet({ title: t('bookings.cancel.title'), content: el('p', null, t(late ? 'bookings.cancel.body.late' : 'bookings.cancel.body.free')), cancelLabel: t('bookings.cancel.keep'), cancelFocus: true,
      actions: [{ label: t('bookings.cancel.confirm'), variant: 'destructive', onClick: async ({ close }) => {
        const { error } = await rpc('transition_booking', { p_booking_id: b.id, p_to: 'canceled', p_reason: null });
        if (error) { toast(t('bookings.cancel.error'), { kind: 'error' }); return; }
        close('done');
      }, keepOpen: true }] });
    if ((await s.result) === 'done') { toast(t('bookings.cancel.done')); announce(t('bookings.cancel.done')); await load(); }
  }

  function reviewSheet() {
    let rating = 0; let comment = '';
    const errP = el('p', { class: 'field__error', id: 'rv-err', role: 'alert' });
    const stars = [1, 2, 3, 4, 5].map((n) => el('label', { class: 'check' }, el('input', { type: 'radio', name: 'rating', value: String(n), onchange: () => { rating = n; errP.textContent = ''; errP.parentElement?.classList.remove('field--error'); } }), el('span', null, t('review.star', { count: n }))));
    const group = el('fieldset', { class: 'field', 'aria-describedby': 'rv-err' }, el('legend', { class: 'field__label' }, t('review.stars')), stars, errP);
    const ta = el('textarea', { class: 'textarea', id: 'rv-text', maxlength: 2000, oninput: (e) => { comment = e.target.value; } });
    const content = el('div', null, el('p', null, t('review.prompt', { name: b.cleaner_profiles?.display_name || '' })), group,
      el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'rv-text' }, t('review.comment.label')), ta, el('p', { class: 'field__hint' }, t('review.comment.hint'))));
    const s = openSheet({ title: t('review.title'), content, actions: [{ label: t('review.cta.submit'), variant: 'primary', keepOpen: true, onClick: async ({ close }) => {
      if (!rating) { group.classList.add('field--error'); errP.textContent = t('review.error.rating'); stars[0].querySelector('input').focus(); return; }
      const { error } = await rpc('submit_review', { p_booking_id: b.id, p_rating: rating, p_body: comment.trim() || null });
      if (error) { errP.textContent = t(error.code === 'already_reviewed' ? 'review.already' : 'review.error.generic'); group.classList.add('field--error'); return; }
      close('done');
    } }] });
    s.result.then((v) => { if (v === 'done') { reviewed = true; render(); announce(t('review.success')); toast(t('review.success')); } });
  }

  async function load() {
    clear(root); root.setAttribute('aria-busy', 'true'); root.append(skeletons(2));
    const { data, error } = await select('bookings', { columns: 'id, status, service_id, home_size, service_date, time_window, starts_at, price_cents, booking_fee_bps, booking_fee_cents, total_cents, cleaner_profiles(display_name), booking_addresses(address_line, unit, city, zip), booking_events(to_status, created_at)', eq: { id }, maybeSingle: true });
    if (error) { clear(root); root.append(errorState({ onRetry: load })); return; }
    if (!data) { clear(root); root.setAttribute('aria-busy', 'false'); root.append(el('div', { class: 'empty' }, el('h2', { class: 'empty__title' }, t('notfound.title')), el('p', null, t('notfound.body')), el('a', { class: 'btn btn--primary', href: '/bookings' }, t('bookings.title')))); return; }
    const prev = b?.status; b = data;
    if (b.status === 'completed') reviewed = Boolean((await select('reviews', { columns: 'id', eq: { booking_id: id }, maybeSingle: true })).data);
    render();
    if (prev && prev !== b.status) announce(t('status.changed', { id: b.id.slice(0, 8), status: t(`status.${b.status}`) }));
  }
  onLangChange(() => { if (b) render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && b) load(); });
  await load();
}
