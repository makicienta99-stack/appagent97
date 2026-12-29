// /schedule: weekly availability grid (autosave) and blocked dates.
import { t } from '../lib/i18n.js';
import { clear, announce } from '../lib/dom.js';
import { formatDay } from './common.js';
import {
  supabase, node, attr, pageHeading, loadingBlock, errorBlock, emptyBlock, linkButton, getMyCleaner, weekdayName, todayNY,
} from './common.js';

const WINDOWS = ['morning', 'afternoon'];
const key = (d, w) => `${d}:${w}`;

export async function renderSchedule(root, { profile }) {
  clear(root);
  root.append(pageHeading('cleaner.schedule.title'), loadingBlock());
  const { cleaner, error } = await getMyCleaner(profile.id);
  clear(root);
  root.append(pageHeading('cleaner.schedule.title'));
  if (error) return root.append(errorBlock(() => renderSchedule(root, { profile })));
  if (!cleaner) {
    return root.append(emptyBlock('cleaner.dash.setup', 'cleaner.dash.setup.body', linkButton('/onboarding', 'cleaner.dash.setup.cta')));
  }
  const cid = cleaner.id;
  const [rulesRes, blocksRes] = await Promise.all([
    supabase.from('availability_rules').select('weekday,time_window').eq('cleaner_id', cid),
    supabase.from('availability_blocks').select('block_date').eq('cleaner_id', cid).gte('block_date', todayNY()).order('block_date'),
  ]);
  if (rulesRes.error || blocksRes.error) return root.append(errorBlock(() => renderSchedule(root, { profile })));

  const saved = new Set(rulesRes.data.map((r) => key(r.weekday, r.time_window)));
  const desired = new Set(saved);
  let blocks = blocksRes.data.map((r) => r.block_date);

  const status = attr(node('p', 'text-2'), { role: 'status' });
  const alertBox = attr(node('div', 'banner banner--error'), { role: 'alert', hidden: true });
  const retry = attr(node('button', 'btn btn--small', t('common.retry')), { type: 'button' });
  alertBox.append(node('span', 'banner__text', t('cleaner.schedule.error')), retry);

  // ---- weekly grid
  root.append(node('p', 'text-2', t('cleaner.schedule.hint')));
  const cells = [];
  for (const w of WINDOWS) {
    const grid = attr(node('div', 'avail'), { role: 'group', 'aria-labelledby': `win-${w}` });
    for (let d = 0; d < 7; d++) grid.append(attr(node('div', 'avail__head', weekdayName(d, 'short')), { 'aria-hidden': 'true' }));
    for (let d = 0; d < 7; d++) {
      const label = t('cleaner.schedule.toggle', { day: weekdayName(d, 'long'), window: t(`cleaner.schedule.${w}`) });
      const b = attr(node('button', 'avail__cell'), { type: 'button', 'aria-label': label, 'aria-pressed': String(desired.has(key(d, w))) });
      const paint = () => { b.textContent = b.getAttribute('aria-pressed') === 'true' ? '✓' : '–'; };
      paint();
      b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on));
        paint();
        if (on) desired.add(key(d, w)); else desired.delete(key(d, w));
        schedule();
      });
      cells.push(b);
      grid.append(b);
    }
    root.append(attr(node('h2', '', t(`cleaner.schedule.${w}`)), { id: `win-${w}` }), grid);
  }
  root.append(status, alertBox);

  let timer = null;
  let running = null;
  let again = false;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(sync, 350);
  }
  async function sync() {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        const add = [...desired].filter((k) => !saved.has(k));
        const del = [...saved].filter((k) => !desired.has(k));
        if (!add.length && !del.length) break;
        try {
          if (add.length) {
            const rows = add.map((k) => { const [d, w] = k.split(':'); return { cleaner_id: cid, weekday: Number(d), time_window: w }; });
            const { error: e } = await supabase.from('availability_rules').insert(rows);
            if (e && e.code !== '23505') throw e;
            add.forEach((k) => saved.add(k));
          }
          for (const k of del) {
            const [d, w] = k.split(':');
            const { error: e } = await supabase.from('availability_rules').delete().eq('cleaner_id', cid).eq('weekday', Number(d)).eq('time_window', w);
            if (e) throw e;
            saved.delete(k);
          }
          alertBox.hidden = true;
          status.textContent = t('cleaner.schedule.saved');
        } catch {
          status.textContent = '';
          alertBox.hidden = false;
          return;
        }
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }
  retry.addEventListener('click', () => { alertBox.hidden = true; sync(); });

  // ---- blocked dates
  const min = todayNY();
  const input = attr(node('input', 'input'), { id: 'block-date', type: 'date', min });
  const addBtn = attr(node('button', 'btn', t('cleaner.schedule.timeoff.add')), { type: 'button' });
  const list = node('ul', 'list');
  const blockStatus = attr(node('p', 'text-2'), { role: 'status' });
  const blockErr = attr(node('p', 'field__error'), { role: 'alert', hidden: true });

  function drawBlocks() {
    clear(list);
    list.hidden = blocks.length === 0;
    blocks.forEach((d, i) => {
      const dateEl = attr(node('span', 'list-row__title', formatDay(d)), { id: `blk-d-${i}` });
      const rm = attr(node('button', 'btn btn--small', t('common.remove')), { type: 'button', id: `blk-b-${i}`, 'aria-labelledby': `blk-b-${i} blk-d-${i}` });
      rm.addEventListener('click', async () => {
        rm.setAttribute('aria-busy', 'true');
        const { error: e } = await supabase.from('availability_blocks').delete().eq('cleaner_id', cid).eq('block_date', d);
        if (e) { rm.removeAttribute('aria-busy'); blockErr.textContent = t('cleaner.schedule.error'); blockErr.hidden = false; return; }
        blocks = blocks.filter((x) => x !== d);
        drawBlocks();
        announce(t('cleaner.schedule.saved'), 'polite');
        input.focus();
      });
      list.append(node('li', 'list-row', node('div', 'list-row__main', dateEl), rm));
    });
  }
  addBtn.addEventListener('click', async () => {
    const v = input.value;
    blockErr.hidden = true;
    if (!v || v < min) { blockErr.textContent = t('cleaner.schedule.error'); blockErr.hidden = false; input.focus(); return; }
    addBtn.setAttribute('aria-busy', 'true');
    const { error: e } = await supabase.from('availability_blocks').insert({ cleaner_id: cid, block_date: v });
    addBtn.removeAttribute('aria-busy');
    if (e && e.code !== '23505') { blockErr.textContent = t('cleaner.schedule.error'); blockErr.hidden = false; return; }
    if (!blocks.includes(v)) blocks = [...blocks, v].sort();
    input.value = '';
    drawBlocks();
    blockStatus.textContent = t('cleaner.schedule.saved');
  });
  root.append(
    node('h2', '', t('cleaner.schedule.timeoff')),
    node('div', 'field', attr(node('label', 'field__label', t('cleaner.schedule.timeoff')), { for: 'block-date' }), input, blockErr),
    addBtn, blockStatus, list,
  );
  drawBlocks();
}
