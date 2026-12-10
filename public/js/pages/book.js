import { initPage, mountInstall } from '../lib/app-shell.js';
import { $, el, clear, announce, skeletons, errorState, pathId, openSheet, setBusy, icon } from '../lib/dom.js';
import { t, onLangChange } from '../lib/i18n.js';
import { select, rpc } from '../lib/api.js';
import { formatMoney, formatWindow, formatDateTime, todayISO } from '../lib/format.js';

const ctx = await initPage({ titleKey: 'book.title', nav: 'public' });
const { profile, flags } = ctx;
const root = $('#root');
const cleanerId = pathId(1);
const qs = new URLSearchParams(location.search);
const KEY = `cc.book.${cleanerId}`;
const WINDOWS = ['morning', 'afternoon'];
const STEPS = ['service', 'time', 'address', 'review'];

let cleaner = null; let services = []; let avail = null; let saved = []; let step = 1;
let quote = null; let quoteErr = false; let quoting = false; let submitting = false; let dirty = false; let formError = null;
let draft = { service: qs.get('service') || '', size: qs.get('size') || '', date: '', window: '', propertyId: '', street: '', unit: '', city: '', zip: qs.get('zip') || '', access: '', save: false, name: '', phone: '' };

try { const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s) { draft = { ...draft, ...s.draft }; step = s.step || 1; dirty = true; } } catch { /* ignore */ }
const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ draft, step })); } catch { /* storage blocked */ } };
const clearDraft = () => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } };
if (profile) { draft.name ||= profile.full_name || ''; draft.phone ||= profile.phone || ''; }

const offered = () => [...new Set(services.map((s) => s.service_id))];
const sizesFor = (svc) => services.filter((s) => s.service_id === svc).map((s) => s.home_size).sort();
function normalize() {
  if (!offered().includes(draft.service)) draft.service = offered().length === 1 ? offered()[0] : '';
  if (draft.service && !sizesFor(draft.service).includes(Number(draft.size))) draft.size = sizesFor(draft.service).length === 1 ? String(sizesFor(draft.service)[0]) : '';
}

// ---------- field helpers ----------
function field(id, labelKey, control, { hint, error } = {}) {
  const ids = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(' ');
  if (ids) control.setAttribute('aria-describedby', ids);
  if (error) control.setAttribute('aria-invalid', 'true');
  return el('div', { class: `field${error ? ' field--error' : ''}` }, el('label', { class: 'field__label', for: id }, t(labelKey)), control,
    hint && el('p', { class: 'field__hint', id: `${id}-hint` }, hint), error && el('p', { class: 'field__error', id: `${id}-err` }, error));
}
const input = (id, key, attrs = {}) => el('input', { class: 'input', id, name: id, value: draft[key], oninput: (e) => { draft[key] = e.target.value; dirty = true; if (['street', 'unit', 'city', 'zip', 'access'].includes(key)) draft.propertyId = ''; persist(); }, ...attrs });
const errs = {};

// ---------- steps ----------
function stepService() {
  const svcOpts = [el('option', { value: '' }, t('book.service.label')), ...offered().map((s) => el('option', { value: s, selected: draft.service === s }, t(`service.${s}`)))];
  const sizeOpts = [el('option', { value: '' }, t('book.size.label')), ...sizesFor(draft.service).map((n) => {
    const row = services.find((s) => s.service_id === draft.service && s.home_size === n);
    return el('option', { value: String(n), selected: String(n) === String(draft.size) }, `${t(`service.size.${n}`)} · ${formatMoney(row.price_cents)}`);
  })];
  return el('div', null,
    field('service', 'book.service.label', el('select', { class: 'select', id: 'service', onchange: (e) => { draft.service = e.target.value; draft.size = ''; dirty = true; normalize(); persist(); renderStep(); } }, svcOpts), { error: errs.service }),
    field('size', 'book.size.label', el('select', { class: 'select', id: 'size', disabled: !draft.service, onchange: (e) => { draft.size = e.target.value; dirty = true; persist(); } }, sizeOpts), { error: errs.size }));
}

function stepTime() {
  const min = todayISO(1);
  const open = (d, w) => (avail ? avail.get(`${d}|${w}`) === true : true);
  const quick = avail ? [...avail.entries()].filter(([k, v]) => v && k.split('|')[0] >= min).slice(0, 4).map(([k]) => k.split('|')) : [];
  return el('div', null,
    quick.length ? el('div', { class: 'stack-s' }, el('p', { class: 'field__label' }, t('cleaner.availability')), el('div', { class: 'chips' }, quick.map(([d, w]) =>
      el('button', { class: 'chip', type: 'button', 'aria-pressed': String(draft.date === d && draft.window === w), onclick: () => { draft.date = d; draft.window = w; dirty = true; persist(); renderStep(); } }, formatWindow(d, w))))) : null,
    field('date', 'book.time.date', el('input', { class: 'input', id: 'date', type: 'date', min, value: draft.date, onchange: (e) => { draft.date = e.target.value; if (draft.window && !open(draft.date, draft.window)) draft.window = ''; dirty = true; persist(); renderStep(); } }), { error: errs.date }),
    el('fieldset', { class: `field${errs.window ? ' field--error' : ''}`, 'aria-describedby': errs.window ? 'window-err' : null },
      el('legend', { class: 'field__label' }, t('book.time.window')),
      WINDOWS.map((w) => {
        const ok = Boolean(draft.date) && open(draft.date, w);
        return el('label', { class: 'check' }, el('input', { type: 'radio', name: 'window', value: w, checked: draft.window === w, disabled: !ok, onchange: () => { draft.window = w; dirty = true; persist(); } }),
          el('span', null, ok || !draft.date ? t(`book.time.window.${w}`) : t('book.time.unavailable', { window: t(`book.time.window.${w}`) })));
      }), errs.window && el('p', { class: 'field__error', id: 'window-err' }, errs.window)));
}

function stepAddress() {
  const savedSel = saved.length ? field('saved', 'book.address.saved', el('select', { class: 'select', id: 'saved', onchange: (e) => {
    const p = saved.find((x) => x.id === e.target.value);
    if (p) Object.assign(draft, { propertyId: p.id, street: p.address_line, unit: p.unit || '', city: p.city, zip: p.zip, access: p.access_notes || '' }); else draft.propertyId = '';
    dirty = true; persist(); renderStep();
  } }, [el('option', { value: '' }, t('book.address.new')), ...saved.map((p) => el('option', { value: p.id, selected: p.id === draft.propertyId }, `${p.label ? `${p.label}: ` : ''}${p.address_line}`))])) : null;
  return el('div', null, savedSel,
    field('street', 'book.address.street', input('street', 'street', { autocomplete: 'address-line1', required: true }), { error: errs.street }),
    field('unit', 'book.address.unit', input('unit', 'unit', { autocomplete: 'address-line2' })),
    field('city', 'book.address.city', input('city', 'city', { autocomplete: 'address-level2', required: true }), { error: errs.city }),
    field('zip', 'book.address.zip', input('zip', 'zip', { autocomplete: 'postal-code', inputmode: 'numeric', maxlength: 5 }), { error: errs.zip }),
    field('access', 'book.address.access', el('textarea', { class: 'textarea', id: 'access', maxlength: 500, oninput: (e) => { draft.access = e.target.value; draft.propertyId = ''; dirty = true; persist(); } }, draft.access), { hint: t('book.address.access.hint') }),
    field('cname', 'book.contact.name', input('cname', 'name', { autocomplete: 'name', required: true }), { error: errs.name }),
    field('cphone', 'book.contact.phone', input('cphone', 'phone', { autocomplete: 'tel', type: 'tel', inputmode: 'tel', required: true }), { error: errs.phone }),
    profile ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: draft.save, onchange: (e) => { draft.save = e.target.checked; persist(); } }), el('span', null, t('book.address.save'))) : null);
}

function line(label, value, strong) {
  return el('div', { class: 'row row--between' }, el(strong ? 'strong' : 'span', null, label), el(strong ? 'strong' : 'span', null, value));
}
function stepReview() {
  const svc = services.find((s) => s.service_id === draft.service && s.home_size === Number(draft.size));
  const summary = el('div', { class: 'card stack-s' },
    line(t('book.review.cleaner'), cleaner.display_name),
    line(`${t(`service.${draft.service}`)}`, t(`service.size.${draft.size}`)),
    line(t('book.review.when'), formatWindow(draft.date, draft.window)),
    line(t('book.review.where'), `${draft.street}${draft.unit ? `, ${draft.unit}` : ''}, ${draft.city} ${draft.zip}`));
  const price = el('div', { class: 'card stack-s' });
  if (quoting) price.append(el('p', { role: 'status' }, t('book.review.quoting')), skeletons(1, 'text'));
  else if (quoteErr || !quote) price.append(el('p', { role: 'alert' }, t('book.review.quoteError')), el('button', { class: 'btn', type: 'button', onclick: fetchQuote }, t('common.retry')));
  else price.append(line(t('book.review.serviceprice'), formatMoney(quote.price_cents)), line(t('book.review.bookingfeePercent', { percent: quote.booking_fee_bps / 100 }), formatMoney(quote.booking_fee_cents)), el('hr'), line(t('book.review.total'), formatMoney(quote.total_cents), true), el('p', { class: 'text-3' }, t('book.review.feeExplain')));
  void svc;
  return el('div', { class: 'stack' }, summary, price,
    !flags.payments_enabled ? el('p', { class: 'text-2' }, `${t('book.review.paymentsSoon')} ${t('book.review.noCharge')}`) : null,
    el('p', { class: 'text-2' }, t('book.review.policy')),
    formError ? el('div', { class: 'banner banner--error', role: 'alert' }, el('span', { class: 'banner__text' }, formError)) : null);
}

// ---------- validation ----------
function validate(n) {
  Object.keys(errs).forEach((k) => delete errs[k]);
  const first = [];
  const bad = (id, key, msg) => { errs[key] = msg; first.push(id); };
  if (n === 1) { if (!draft.service) bad('service', 'service', t('book.error.service')); if (!draft.size) bad('size', 'size', t('book.error.size')); }
  if (n === 2) {
    if (!draft.date || draft.date < todayISO(1)) bad('date', 'date', t('book.error.date'));
    else if (!draft.window) bad('date', 'window', t('book.error.window'));
  }
  if (n === 3) {
    if (!draft.street.trim()) bad('street', 'street', t('book.error.street'));
    if (!draft.city.trim()) bad('city', 'city', t('book.error.city'));
    if (!/^\d{5}$/.test(draft.zip.trim())) bad('zip', 'zip', t('book.error.zip'));
    if (!draft.name.trim()) bad('cname', 'name', t('book.error.contactName'));
    if (!draft.phone.trim()) bad('cphone', 'phone', t('book.error.contactPhone'));
  }
  return first[0] || null;
}

// ---------- data ----------
async function fetchQuote() {
  quoting = true; quoteErr = false; quote = null; renderStep();
  const { data, error } = await rpc('quote_booking', { p_cleaner_id: cleanerId, p_service_id: draft.service, p_home_size: Number(draft.size) }, { context: 'book' });
  quoting = false;
  if (error || !data || !data[0]) quoteErr = true; else quote = data[0];
  renderStep();
  announce(quote ? t('book.review.total') + ' ' + formatMoney(quote.total_cents) : t('book.review.quoteError'));
}

async function submit() {
  if (submitting || !quote) return;
  if (!profile) { signInSheet(); return; }
  if (profile.role !== 'customer') { formError = t('error.forbidden'); renderStep(); return; }
  if (!profile.account_type_chosen_at) { location.assign(`/welcome?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
  submitting = true; formError = null; renderStep();
  const useSaved = draft.propertyId && saved.some((p) => p.id === draft.propertyId);
  const { data, error } = await rpc('create_booking', {
    p_cleaner_id: cleanerId, p_service_id: draft.service, p_home_size: Number(draft.size), p_service_date: draft.date, p_time_window: draft.window,
    p_property_id: useSaved ? draft.propertyId : null,
    p_address: useSaved ? null : { address_line: draft.street.trim(), unit: draft.unit.trim() || null, city: draft.city.trim(), zip: draft.zip.trim(), access_notes: draft.access.trim() || null },
    p_save_address: Boolean(draft.save && !useSaved), p_contact_name: draft.name.trim(), p_contact_phone: draft.phone.trim(), p_notes: null,
    p_expected_total_cents: quote.total_cents,
  }, { context: 'book' });
  submitting = false;
  if (error) {
    if (error.code === 'slot_unavailable' || error.code === 'too_soon') { step = 2; errs.window = t(error.key); }
    else if (error.code === 'price_changed') { formError = t(error.key); persist(); renderStep(); await fetchQuote(); return; }
    else if (error.code === 'invalid_zip') { step = 3; errs.zip = t(error.key); }
    else if (error.code === 'sign_in_required') { signInSheet(); renderStep(); return; }
    else formError = !navigator.onLine || error.code === 'network' ? t('book.error.offline') : error.code === 'unknown' ? t('book.error.generic') : t(error.key);
    persist(); renderStep(); if (step !== 4) { const h = $('.book-step-title'); h?.focus(); announce(t(error.key), 'assertive'); } else announce(formError, 'assertive');
    return;
  }
  clearDraft();
  await showSuccess(data);
}

function signInSheet() {
  const next = encodeURIComponent(location.pathname + location.search);
  step = 4; persist();
  openSheet({ title: t('book.signin.title'), content: el('p', null, t('book.signin.body')), actions: [
    { label: t('auth.signin.signupLink'), onClick: () => location.assign(`/signup?next=${next}`), keepOpen: true },
    { label: t('nav.signin'), variant: 'primary', autofocus: true, onClick: () => location.assign(`/signin?next=${next}`), keepOpen: true },
  ] });
}

function icsFor(b, title) {
  const f = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = (s) => String(s).replace(/([,;\\])/g, '\\$1');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CleanConnect SF//EN', 'BEGIN:VEVENT', `UID:${b.id}@cleanconnect`, `DTSTAMP:${f(new Date().toISOString())}`, `DTSTART:${f(b.starts_at)}`, `DTEND:${f(b.ends_at)}`, `SUMMARY:${esc(title)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

async function showSuccess(id) {
  const { data: b } = await select('bookings', { columns: 'id, reply_by, starts_at, ends_at', eq: { id }, maybeSingle: true });
  clear(root); root.setAttribute('aria-busy', 'false');
  const h = el('h2', { tabindex: '-1' }, t('book.success.title'));
  const slot = el('div', { id: 'install-slot' });
  root.append(h, el('p', { class: 'pill pill--requested' }, t('book.success.status')),
    el('p', null, t('book.success.body', { name: cleaner.display_name, deadline: b?.reply_by ? formatDateTime(b.reply_by) : '' })),
    el('h3', null, t('book.success.next')), el('ol', { class: 'steps' }, [1, 2, 3].map((n) => el('li', null, el('span', null, t(`book.success.next${n}`))))),
    el('div', { class: 'stack-s' }, el('a', { class: 'btn btn--primary btn--block', href: `/bookings/${encodeURIComponent(id)}` }, t('book.success.view')),
      b ? el('button', { class: 'btn btn--block', type: 'button', onclick: () => {
        const url = URL.createObjectURL(new Blob([icsFor(b, `${t('app.name')}: ${t(`service.${draft.service}`)}`)], { type: 'text/calendar' }));
        const a = el('a', { href: url, download: 'cleanconnect-booking.ics' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      } }, t('book.success.calendar')) : null), slot);
  mountInstall(slot, { context: 'booked' });
  h.focus(); announce(t('book.success.title'));
}

// ---------- chrome of the flow ----------
const leave = () => { clearDraft(); location.assign(cleaner ? `/cleaners/${encodeURIComponent(cleanerId)}` : '/search'); };
async function cancelFlow() {
  if (!dirty) { leave(); return; }
  const s = openSheet({ title: t('book.discard.title'), content: el('p', null, t('book.discard.body')), cancelLabel: t('book.discard.keep'), cancelFocus: true, actions: [{ label: t('book.discard.confirm'), variant: 'destructive' }] });
  if ((await s.result) !== 'cancel') leave();
}

async function goto(n, { focus = true } = {}) {
  step = n; persist(); formError = null;
  if (n === 4) { renderStep(); fetchQuote(); } else renderStep();
  if (focus) { const h = $('.book-step-title'); if (h) h.focus(); announce(`${t('common.stepOf', { current: step, total: 4 })}. ${t(`book.step.${STEPS[step - 1]}`)}`); }
}

async function next() {
  const bad = validate(step);
  if (bad) { renderStep(); announce(Object.values(errs)[0], 'assertive'); document.getElementById(bad)?.focus(); return; }
  if (step < 4) goto(step + 1);
  else submit();
}

function renderStep() {
  clear(root); root.setAttribute('aria-busy', 'false');
  const body = [stepService, stepTime, stepAddress, stepReview][step - 1]();
  const label = step === 4 ? (quote ? t('book.cta.confirm', { amount: formatMoney(quote.total_cents) }) : quoting ? t('book.review.quoting') : t('book.cta.confirm', { amount: '' })) : t('book.cta.next');
  const cta = el('button', { class: 'btn btn--primary btn--block', type: 'submit', disabled: step === 4 && (!quote || quoting), 'aria-busy': submitting ? 'true' : null }, submitting ? t('book.cta.confirming') : label);
  if (submitting) setBusy(cta, true);
  root.append(
    el('div', { class: 'row row--between' },
      el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => (step > 1 ? goto(step - 1) : cancelFlow()) }, '‹ ', t('nav.back')),
      el('button', { class: 'btn btn--ghost btn--icon', type: 'button', 'aria-label': t('common.cancel'), onclick: cancelFlow }, '✕')),
    el('p', { class: 'text-2', role: 'status' }, t('common.stepOf', { current: step, total: 4 })),
    el('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); next(); } },
      el('h2', { class: 'book-step-title', tabindex: '-1' }, t(`book.step.${STEPS[step - 1]}`)), body, el('div', { class: 'sticky-cta' }, cta)));
}

// ---------- load ----------
function notFound() {
  clear(root); root.setAttribute('aria-busy', 'false');
  root.append(el('div', { class: 'empty' }, el('div', { class: 'empty__icon' }, icon('search')), el('h2', { class: 'empty__title' }, t('cleaner.notfound.title')), el('p', null, t('cleaner.notfound.body')), el('a', { class: 'btn btn--primary', href: '/search' }, t('cleaner.notfound.cta'))));
}
async function load() {
  clear(root); root.setAttribute('aria-busy', 'true'); root.append(skeletons(2));
  const [c, av, props] = await Promise.all([
    select('cleaner_profiles', { columns: 'id, display_name, cleaner_services(service_id, home_size, price_cents, is_active)', eq: { id: cleanerId }, maybeSingle: true }),
    rpc('get_cleaner_availability', { p_cleaner_id: cleanerId, p_from: todayISO(1), p_days: 28 }),
    profile ? select('properties', { columns: 'id, label, address_line, unit, city, zip, access_notes', order: { column: 'created_at', ascending: false } }) : { data: [] },
  ]);
  if (c.error) { clear(root); root.append(errorState({ onRetry: load })); return; }
  if (!c.data) { notFound(); return; }
  cleaner = c.data; services = (cleaner.cleaner_services || []).filter((s) => s.is_active);
  avail = av.error ? null : new Map((av.data || []).map((r) => [`${r.service_date}|${r.time_window}`, r.available]));
  saved = props.data || [];
  normalize();
  if (step > 1 && !(draft.service && draft.size)) step = 1;
  renderStep();
  if (step === 4) fetchQuote();
}
onLangChange(() => { if (cleaner && !$('#install-slot')) renderStep(); });
window.addEventListener('online', () => { if (formError === t('book.error.offline')) { formError = null; renderStep(); } });
await load();
