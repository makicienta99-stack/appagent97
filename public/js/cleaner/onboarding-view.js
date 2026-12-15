// /onboarding: About you -> Services and prices -> Where you work -> Review and submit.
// Each Next saves a draft to Supabase (resumable). No photo step (no Storage in this build).
import { t } from '../lib/i18n.js';
import { clear, announce } from '../lib/dom.js';
import { rpc } from '../lib/api.js';
import { openSheet } from './dialog.js';
import {
  supabase, node, attr, pageHeading, loadingBlock, errorBlock, linkButton, bgBadge, money, getMyCleaner, dbErrorKey,
} from './common.js';

const STEPS = ['basics', 'services', 'area', 'review'];
const SIZES = [1, 2, 3, 4];
const LANGS = ['en', 'es'];

/** '150' / '150.5' / '$150.00' -> cents, or null. Range $25 to $2,000 (cleaner_services check). */
export function dollarsToCents(str) {
  const m = String(str).trim().replace(/^\$/, '').match(/^(\d{1,4})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0') || 0);
  return cents >= 2500 && cents <= 200000 ? cents : null;
}

export function parseZips(str) {
  return [...new Set(String(str).split(/[\s,;]+/).filter(Boolean))];
}

export async function renderOnboarding(root, { profile, flags }) {
  clear(root);
  root.append(pageHeading('cleaner.onboarding.title'), loadingBlock());
  const [{ cleaner: loaded, error }, svc, guides, own] = await Promise.all([
    getMyCleaner(profile.id),
    supabase.from('services').select('id,sort_order').eq('bookable', true).order('sort_order'),
    supabase.from('service_price_guides').select('service_id,home_size,guide_cents'),
    Promise.all([
      supabase.from('cleaner_services').select('id,service_id,home_size,price_cents,is_active').eq('cleaner_id', profile.id),
      supabase.from('cleaner_zips').select('zip').eq('cleaner_id', profile.id),
      supabase.from('availability_rules').select('weekday').eq('cleaner_id', profile.id),
    ]),
  ]);
  const [svcRows, zipRows, ruleRows] = own;
  clear(root);
  if (error || svc.error || svcRows.error || zipRows.error || ruleRows.error) {
    root.append(pageHeading('cleaner.onboarding.title'), errorBlock(() => renderOnboarding(root, { profile, flags })));
    return;
  }

  let cleaner = loaded;
  let reviewNote = null; // review_note lives in cleaner_review_notes (own row only)
  if (cleaner && cleaner.status === 'changes_requested') {
    const n = await supabase.from('cleaner_review_notes').select('note').eq('cleaner_id', profile.id).maybeSingle();
    reviewNote = n.data ? n.data.note : null;
  }
  const state = {
    cleaner,
    name: (cleaner && cleaner.display_name) || profile.full_name || '',
    bio: (cleaner && cleaner.bio) || '',
    years: cleaner && cleaner.years_experience !== null && cleaner.years_experience !== undefined ? String(cleaner.years_experience) : '',
    languages: new Set((cleaner && cleaner.languages) || [profile.preferred_language || 'en']),
    prices: {}, // `${service}:${size}` -> string dollars
    existing: new Map(svcRows.data.map((r) => [`${r.service_id}:${r.home_size}`, r])),
    zips: zipRows.data.map((r) => r.zip),
    rules: ruleRows.data.length,
  };
  for (const r of svcRows.data) if (r.is_active) state.prices[`${r.service_id}:${r.home_size}`] = (r.price_cents / 100).toFixed(2).replace(/\.00$/, '');
  const services = svc.data.map((s) => s.id);
  const guide = new Map((guides.data || []).map((g) => [`${g.service_id}:${g.home_size}`, g.guide_cents]));

  const locked = cleaner && !['draft', 'changes_requested'].includes(cleaner.status);
  if (locked) return renderStatus(root, state, flags);

  let step = !cleaner ? 0 : !svcRows.data.length ? 1 : !zipRows.data.length ? 2 : 3;
  const live = attr(node('p', 'visually-hidden'), { role: 'status' });

  function draw() {
    clear(root);
    root.append(
      pageHeading('cleaner.onboarding.title'),
      node('p', 'text-2', t('common.stepOf', { current: step + 1, total: STEPS.length })),
      live,
    );
    if (cleaner && cleaner.status === 'changes_requested') {
      root.append(node('div', 'banner', node('div', 'banner__text', node('p', '', t('cleaner.status.changes_requested.help')), reviewNote ? node('p', '', reviewNote) : null)));
    }
    const h = node('h2', '', t(`cleaner.onboarding.step.${STEPS[step]}`));
    const form = attr(node('form', 'stack'), { novalidate: true });
    form.append(h);
    const errs = attr(node('div', 'form-error-summary'), { role: 'alert', hidden: true, tabindex: '-1' });
    const builders = [basics, servicesStep, area, review];
    builders[step](form, errs);
    root.append(form);
    h.setAttribute('tabindex', '-1');
    h.focus();
  }

  function actions(form, nextKey, onNext, errs) {
    const next = attr(node('button', 'btn btn--primary btn--block', t(nextKey)), { type: 'submit' });
    const wrap = node('div', 'sticky-cta stack-s', next);
    if (step > 0) {
      const back = attr(node('button', 'btn btn--block', t('nav.back')), { type: 'button' });
      back.addEventListener('click', () => { step -= 1; draw(); });
      wrap.append(back);
    }
    form.append(errs, wrap);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (next.getAttribute('aria-busy')) return;
      errs.hidden = true;
      next.setAttribute('aria-busy', 'true');
      let msgs;
      try { msgs = (await onNext()) || []; } catch (x) { msgs = [dbErrorKey(x)]; }
      next.removeAttribute('aria-busy');
      if (msgs.length) {
        clear(errs);
        errs.append(...msgs.map((m) => node('p', '', t(m.key || m, m.params))));
        errs.hidden = false;
        errs.focus();
        return;
      }
      if (step < STEPS.length - 1) { step += 1; draw(); live.textContent = t('cleaner.onboarding.draft'); announce(t('cleaner.onboarding.draft'), 'polite'); }
    });
  }

  function field(id, labelKey, control, hintKey) {
    const kids = [attr(node('label', 'field__label', t(labelKey)), { for: id }), control];
    if (hintKey) { attr(control, { 'aria-describedby': `${id}-hint` }); kids.splice(1, 0, attr(node('p', 'field__hint', t(hintKey)), { id: `${id}-hint` })); }
    return node('div', 'field', ...kids);
  }

  // ---- step 1
  function basics(form, errs) {
    const name = attr(node('input', 'input'), { id: 'ob-name', type: 'text', autocomplete: 'name', maxlength: '60', value: state.name });
    const bio = attr(node('textarea', 'textarea'), { id: 'ob-bio', maxlength: '1500' });
    bio.value = state.bio;
    const years = attr(node('input', 'input'), { id: 'ob-years', type: 'text', inputmode: 'numeric', maxlength: '2', value: state.years });
    const langs = attr(node('fieldset', 'field'), {});
    langs.append(node('legend', 'field__label', t('cleaner.onboarding.languages')));
    const boxes = LANGS.map((l) => {
      const cb = attr(node('input'), { type: 'checkbox', id: `ob-lang-${l}`, value: l });
      cb.checked = state.languages.has(l);
      langs.append(node('label', 'check', cb, node('span', '', t(`app.language.${l}`))));
      return cb;
    });
    form.append(field('ob-name', 'cleaner.onboarding.name', name), field('ob-bio', 'cleaner.onboarding.bio', bio, 'cleaner.onboarding.bio.hint'), langs, field('ob-years', 'cleaner.onboarding.years', years));
    actions(form, 'common.next', async () => {
      const n = name.value.trim();
      const y = years.value.trim();
      if (n.length < 2) { name.setAttribute('aria-invalid', 'true'); name.focus(); return ['cleaner.onboarding.error.name']; }
      name.removeAttribute('aria-invalid');
      const yrs = y === '' ? 0 : Number(y);
      if (!Number.isInteger(yrs) || yrs < 0 || yrs > 60) { years.setAttribute('aria-invalid', 'true'); years.focus(); return ['error.generic.body']; }
      const languages = boxes.filter((b) => b.checked).map((b) => b.value);
      const row = { display_name: n, bio: bio.value.trim(), years_experience: yrs, languages };
      // An approved profile goes back to review (DB trigger) when these fields change: confirm first.
      const changed = n !== state.name || row.bio !== state.bio || [...languages].sort().join() !== [...state.languages].sort().join();
      if (cleaner && cleaner.status === 'approved' && changed) {
        const ok = await openSheet({ title: t('cleaner.profile.reapprove.title'), body: t('cleaner.profile.reapprove.body'), confirmKey: 'cleaner.profile.reapprove.confirm', onConfirm: async () => null, trigger: document.activeElement });
        if (!ok) return ['cleaner.profile.reapprove.cancelled'];
      }
      const res = state.cleaner
        ? await supabase.from('cleaner_profiles').update(row).eq('id', profile.id).select('id,status').maybeSingle()
        : await supabase.from('cleaner_profiles').insert({ id: profile.id, ...row }).select('id,status').maybeSingle();
      if (res.error) return [dbErrorKey(res.error)];
      Object.assign(state, { name: n, bio: row.bio, years: String(yrs), languages: new Set(languages) });
      cleaner = { ...(cleaner || { id: profile.id, status: 'draft' }), ...(res.data || {}) };
      state.cleaner = cleaner;
      return [];
    }, errs);
  }

  // ---- step 2
  function servicesStep(form, errs) {
    form.append(node('p', 'text-2', t('cleaner.onboarding.price.hint')));
    const inputs = [];
    const takeEls = new Map();
    let timer = null;
    for (const s of services) {
      const fs = node('fieldset', 'card stack-s', node('legend', 'card__title', t(`service.${s}`)));
      for (const n of SIZES) {
        const k = `${s}:${n}`;
        const id = `ob-p-${s}-${n}`;
        const inp = attr(node('input', 'input'), { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': `${id}-take`, value: state.prices[k] || '' });
        if (guide.has(k)) inp.setAttribute('placeholder', String(guide.get(k) / 100));
        const take = attr(node('p', 'field__hint'), { id: `${id}-take` });
        takeEls.set(inp, take);
        inp.addEventListener('input', () => {
          clearTimeout(timer);
          take.textContent = '';
          timer = setTimeout(() => preview(inp), 500);
        });
        inputs.push({ k, inp });
        fs.append(node('div', 'field', attr(node('label', 'field__label', t('cleaner.onboarding.price.label', { service: t(`service.size.${n}`) })), { for: id }), inp, take));
      }
      form.append(fs);
    }
    async function preview(inp) {
      const c = dollarsToCents(inp.value);
      if (c === null || c === undefined) return;
      const { data } = await rpc('preview_cleaner_payout', { p_price_cents: c });
      const r = Array.isArray(data) ? data[0] : data;
      if (!r || !inp.isConnected) return;
      const msg = t('cleaner.onboarding.price.take', { amount: money(r.payout_cents) });
      takeEls.get(inp).textContent = msg;
      live.textContent = msg;
    }
    inputs.forEach(({ inp }) => { if (inp.value) preview(inp); });
    actions(form, 'common.next', async () => {
      const want = new Map();
      let bad = null;
      for (const { k, inp } of inputs) {
        inp.removeAttribute('aria-invalid');
        const v = inp.value.trim();
        if (!v) continue;
        const c = dollarsToCents(v);
        if (c === null || c === undefined) { inp.setAttribute('aria-invalid', 'true'); bad = bad || inp; } else want.set(k, c);
      }
      if (bad) { bad.focus(); return ['cleaner.onboarding.error.price']; }
      if (!want.size) { inputs[0].inp.focus(); return ['cleaner.onboarding.error.services']; }
      const ins = [];
      for (const [k, c] of want) {
        const [service_id, size] = k.split(':');
        const ex = state.existing.get(k);
        if (!ex) ins.push({ cleaner_id: profile.id, service_id, home_size: Number(size), price_cents: c, is_active: true });
        else if (ex.price_cents !== c || !ex.is_active) {
          const { error: e } = await supabase.from('cleaner_services').update({ price_cents: c, is_active: true }).eq('id', ex.id);
          if (e) return [dbErrorKey(e)];
        }
      }
      if (ins.length) { const { error: e } = await supabase.from('cleaner_services').insert(ins); if (e) return [dbErrorKey(e)]; }
      for (const [k, ex] of state.existing) {
        if (!want.has(k)) { const { error: e } = await supabase.from('cleaner_services').delete().eq('id', ex.id); if (e) return [dbErrorKey(e)]; }
      }
      const { data } = await supabase.from('cleaner_services').select('id,service_id,home_size,price_cents,is_active').eq('cleaner_id', profile.id);
      state.existing = new Map((data || []).map((r) => [`${r.service_id}:${r.home_size}`, r]));
      state.prices = Object.fromEntries([...want].map(([k, c]) => [k, String(c / 100)]));
      return [];
    }, errs);
  }

  // ---- step 3
  function area(form, errs) {
    const zips = attr(node('input', 'input'), { id: 'ob-zips', type: 'text', inputmode: 'numeric', autocomplete: 'postal-code', value: state.zips.join(', ') });
    form.append(field('ob-zips', 'cleaner.onboarding.zips', zips, 'cleaner.onboarding.zips.hint'));
    actions(form, 'common.next', async () => {
      const list = parseZips(zips.value);
      zips.removeAttribute('aria-invalid');
      if (!list.length || list.some((z) => !/^\d{5}$/.test(z))) { zips.setAttribute('aria-invalid', 'true'); zips.focus(); return ['cleaner.onboarding.error.zips']; }
      const { data, error: e } = await supabase.from('zip_codes').select('zip').in('zip', list);
      if (e) return [dbErrorKey(e)];
      const known = new Set(data.map((r) => r.zip));
      const unknown = list.filter((z) => !known.has(z));
      if (unknown.length) { zips.setAttribute('aria-invalid', 'true'); zips.focus(); return [{ key: 'cleaner.onboarding.error.zipUnknown', params: { zips: unknown.join(', ') } }]; }
      const add = list.filter((z) => !state.zips.includes(z));
      const del = state.zips.filter((z) => !list.includes(z));
      if (add.length) { const { error: e2 } = await supabase.from('cleaner_zips').insert(add.map((zip) => ({ cleaner_id: profile.id, zip }))); if (e2 && e2.code !== '23505') return [dbErrorKey(e2)]; }
      if (del.length) { const { error: e3 } = await supabase.from('cleaner_zips').delete().eq('cleaner_id', profile.id).in('zip', del); if (e3) return [dbErrorKey(e3)]; }
      state.zips = list;
      return [];
    }, errs);
  }

  // ---- step 4
  function review(form, errs) {
    const count = [...state.existing.values()].filter((r) => r.is_active).length;
    form.append(node('div', 'card stack-s',
      node('p', '', node('strong', '', state.name)),
      node('p', 'text-2', t('cleaner.onboarding.review.services', { count })),
      node('p', 'text-2', t('cleaner.onboarding.review.zips', { zips: state.zips.join(', ') })),
      node('p', 'text-2', t('cleaner.onboarding.review.schedule', { count: state.rules })),
      attr(node('a', '', t('nav.schedule')), { href: '/schedule' }),
    ));
    actions(form, 'cleaner.onboarding.submit', async () => {
      const { error: e } = await rpc('submit_cleaner_profile', {});
      if (e) return [e.code === 'profile_incomplete' ? 'cleaner.onboarding.error.incomplete' : e.key || 'error.generic.body'];
      const { cleaner: c } = await getMyCleaner(profile.id);
      renderStatus(root, { ...state, cleaner: c || { status: 'pending_review', background_check_status: 'none' } }, flags, true);
      return null;
    }, errs);
  }

  draw();
}

/** Shown once submitted or approved: status, listing switch, honest background-check box. */
function renderStatus(root, state, flags, justSubmitted = false) {
  clear(root);
  const c = state.cleaner;
  root.append(pageHeading(justSubmitted ? 'cleaner.onboarding.done.title' : 'cleaner.onboarding.title'));
  if (justSubmitted) root.append(node('p', '', t('cleaner.onboarding.done.body')));
  root.append(node('div', 'card stack-s',
    node('div', 'row', node('strong', '', t('cleaner.status.' + c.status)), node('span', 'badge badge--info', t('cleaner.status.' + c.status))),
    node('p', 'text-2', t(`cleaner.status.${c.status}.help`)),
  ));
  if (c.status === 'approved') {
    const cb = attr(node('input'), { type: 'checkbox', id: 'ob-listed' });
    cb.checked = !!c.is_listed;
    const st = attr(node('p', 'text-2'), { role: 'status' });
    cb.addEventListener('change', async () => {
      const { error } = await supabase.from('cleaner_profiles').update({ is_listed: cb.checked }).eq('id', c.id);
      if (error) { cb.checked = !cb.checked; st.textContent = t('error.generic.body'); } else st.textContent = t('common.saved');
    });
    root.append(node('label', 'check', cb, node('span', '', t('cleaner.onboarding.listed'))), st);
  }
  root.append(node('div', 'card stack-s',
    node('h2', '', t('cleaner.onboarding.bg.title')),
    node('div', 'row', bgBadge(c.background_check_status)),
    node('p', 'text-2', t('cleaner.onboarding.bg.body')),
  ), linkButton('/dashboard', 'cleaner.dash.title'));
  void flags;
}
