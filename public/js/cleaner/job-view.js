// /jobs/:id: request or job detail. The address is only requested once the booking is accepted or completed.
import { t } from '../lib/i18n.js';
import { clear, announce } from '../lib/dom.js';
import { rpc } from '../lib/api.js';
import { formatDateTime, formatWindow } from '../lib/format.js';
import {
  supabase, node, attr, pageHeading, loadingBlock, errorBlock, money, statusPill, effectiveStatus, watchOnline, focusHeading, BOOKING_COLS,
} from './common.js';
import { openSheet } from './dialog.js';

export function jobIdFromLocation() {
  const q = new URLSearchParams(location.search).get('id');
  if (q) return q;
  const last = location.pathname.replace(/\/+$/, '').split('/').pop();
  return last && last !== 'job' && last !== 'job.html' && last !== 'jobs' ? last : null;
}

const kv = (labelKey, value, strong = false, params) =>
  node('div', 'row row--between', node('span', 'text-2', t(labelKey, params)), strong ? node('strong', '', value) : node('span', '', value));

export async function renderJob(root, { id = jobIdFromLocation() } = {}) {
  clear(root);
  const back = attr(node('a', 'btn btn--ghost btn--small', t('nav.backTo', { page: t('nav.jobs') })), { href: '/jobs' });
  const view = node('div', 'stack');
  let unwatch = null;
  const live = attr(node('p', 'visually-hidden'), { role: 'status' });
  root.append(back, live, view);

  async function load() {
    clear(view);
    view.append(loadingBlock());
    if (!id) return notFound();
    const { data: b, error } = await supabase.from('bookings').select(BOOKING_COLS).eq('id', id).maybeSingle();
    if (error) { clear(view); view.append(errorBlock(load)); return; }
    if (!b) return notFound();
    const status = effectiveStatus(b);
    const { data: z } = await supabase.from('zip_codes').select('city').eq('zip', b.zip).maybeSingle();
    let addr = null;
    let notes = null;
    if (status === 'accepted' || status === 'completed') {
      // customer_notes lives in booking_addresses (hidden from the cleaner until accept)
      const a = await supabase.from('booking_addresses').select('address_line,unit,city,zip,access_notes,customer_notes,contact_name,contact_phone').eq('booking_id', b.id).maybeSingle();
      addr = a.data;
      notes = a.data && a.data.customer_notes;
    }
    draw(b, status, z && z.city, addr, notes);
  }

  function notFound() {
    clear(view);
    view.append(pageHeading('notfound.title'), node('p', '', t('notfound.body')), attr(node('a', 'btn btn--primary', t('nav.jobs')), { href: '/jobs' }));
    focusHeading(view);
  }

  function draw(b, status, city, addr, notes) {
    clear(view);
    const offlineHint = attr(node('p', 'text-3', t('offline.banner')), { id: 'job-offline', hidden: true });
    view.append(
      pageHeading('cleaner.request.title'),
      node('div', 'row', statusPill(status)),
    );
    if (status === 'requested') view.append(node('p', 'text-2', t('cleaner.request.expires', { deadline: formatDateTime(b.reply_by) })));
    if (status === 'expired') view.append(node('p', 'banner', t('status.expired.cleanerHelp')));

    view.append(node('div', 'card stack-s',
      kv('cleaner.request.service', `${t(`service.${b.service_id}`)}, ${t(`service.size.${b.home_size}`)}`),
      kv('cleaner.request.when', formatWindow(b.service_date, b.time_window)),
      kv('cleaner.request.where', city ? `${city} ${b.zip}` : b.zip),
    ));
    if (!addr) view.append(node('p', 'text-2', t('cleaner.request.where.after')));
    view.append(node('div', 'card stack-s',
      kv('cleaner.request.price', money(b.price_cents)),
      kv('cleaner.request.commission', `−${money(b.commission_cents)}`, false, { percent: b.commission_bps / 100 }),
      kv('cleaner.request.youGet', money(b.cleaner_payout_cents), true),
    ));
    if (addr) {
      const phone = addr.contact_phone ? attr(node('a', '', addr.contact_phone), { href: `tel:${addr.contact_phone}` }) : null;
      view.append(node('div', 'card stack-s',
        node('h2', '', t('cleaner.job.address')),
        node('p', '', [addr.address_line, addr.unit, `${addr.city || ''} ${addr.zip || ''}`.trim()].filter(Boolean).join(', ')),
        addr.access_notes ? kv('cleaner.job.access', addr.access_notes) : null,
        addr.contact_name ? kv('cleaner.job.contact', addr.contact_name) : null,
        phone ? node('div', 'row row--between', node('span', 'text-2', t('cleaner.job.phone')), phone) : null,
        notes ? kv('cleaner.job.notes', notes) : null,
      ));
    }

    const actions = node('div', 'sticky-cta stack-s');
    const buttons = [];
    let busy = false;

    async function answer(to, trigger, successKey, sheet) {
      if (busy) return;
      busy = true;
      const okd = await openSheet({
        ...sheet,
        trigger,
        onConfirm: async (reason) => {
          const { error } = await rpc('transition_booking', { p_booking_id: b.id, p_to: to, p_reason: reason || null });
          if (error) return error.code === 'not_allowed' ? 'cleaner.request.error.notApproved' : (error.key || 'error.generic.body');
          return null;
        },
      });
      busy = false;
      if (okd) {
        announce(t(successKey), 'polite');
        await load();
        focusHeading(view);
      }
    }

    if (status === 'requested') {
      const accept = attr(node('button', 'btn btn--primary btn--block', t('cleaner.request.accept')), { type: 'button' });
      const decline = attr(node('button', 'btn btn--block', t('cleaner.request.decline')), { type: 'button' });
      accept.addEventListener('click', () => answer('accepted', accept, 'cleaner.request.accepted', {
        title: t('cleaner.request.accept.title'),
        body: t('cleaner.request.accept.body', { date: formatWindow(b.service_date, b.time_window) }),
        confirmKey: 'cleaner.request.accept.confirm',
      }));
      decline.addEventListener('click', () => answer('declined', decline, 'cleaner.request.declined', {
        title: t('cleaner.request.decline.title'),
        body: t('cleaner.request.decline.body'),
        fieldLabel: t('cleaner.request.decline.reason'),
        confirmKey: 'cleaner.request.decline.confirm',
        destructive: true,
      }));
      buttons.push(accept, decline);
      actions.append(accept, decline);
    } else if (status === 'accepted') {
      const done = attr(node('button', 'btn btn--primary btn--block', t('cleaner.complete.cta')), { type: 'button' });
      const started = Date.parse(b.starts_at) <= Date.now();
      done.addEventListener('click', () => started && answer('completed', done, 'cleaner.complete.done', {
        title: t('cleaner.complete.title'), body: t('cleaner.complete.body'), confirmKey: 'cleaner.complete.confirm',
      }));
      if (!started) {
        attr(done, { 'aria-disabled': 'true', 'aria-describedby': 'job-notyet' });
        actions.append(done, attr(node('p', 'text-3', t('cleaner.complete.notYet')), { id: 'job-notyet' }));
      } else {
        buttons.push(done);
        actions.append(done);
      }
    }
    if (actions.children.length) {
      view.append(actions, offlineHint);
      if (unwatch) unwatch();
      unwatch = watchOnline((on) => {
        offlineHint.hidden = on;
        buttons.forEach((bt) => {
          if (on) { bt.removeAttribute('aria-disabled'); bt.removeAttribute('aria-describedby'); bt.disabled = false; }
          else { bt.disabled = true; bt.setAttribute('aria-describedby', 'job-offline'); }
        });
      });
    }
  }

  await load();
  const h = view.querySelector('h1');
  if (h) { h.setAttribute('tabindex', '-1'); }
}
