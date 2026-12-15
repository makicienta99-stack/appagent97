// Proposals: deploy banner (D-007), list with batch selection (D-006), detail with full diff, approve dialog with
// TOTP (D-017) and reject dialog. Approve is only enabled when security + QA PASS (and the role-SQL verdict, D-018),
// but the server re-checks all of it: this file is UX, never the control.
import { el, clear, announce, focusFirst } from '../dom.js';
import { t } from '../i18n.js';
import { api } from '../api.js';
import { keyFor } from '../errors.js';
import { diffLines, countChanges, withContext } from '../diff.js';

const stats = new Map(); // proposal id -> { added, removed } once the diff was viewed

// ---------- deploy banner ----------
export function deployBanner(d) {
  if (!d) return null;
  const state = ['normal', 'warning', 'stop'].includes(d.state) ? d.state : 'normal';
  const fill = el('span');
  fill.style.width = `${Math.min(100, Math.round((d.used / (d.limit || 20)) * 100))}%`; // CSSOM: allowed by style-src 'self'
  const textKey = state === 'stop' ? 'console.deploys.stop' : state === 'warning' ? 'console.deploys.warn' : 'console.deploys.ok';
  return el('section', { class: `deploy-banner deploy-banner--${state}`, role: state === 'normal' ? null : 'status', 'aria-label': t('console.deploys.title') },
    el('span', { class: 'deploy-banner__count', text: t('console.deploys.count', { used: d.used }) }),
    el('span', { class: 'deploy-banner__text' },
      el('span', { text: t(textKey) }), ' ',
      el('span', { class: 'text-3', text: t('console.deploys.reset', { date: d.resetsOn }) }),
      el('span', { class: 'meter', role: 'img', 'aria-label': t('console.deploys.label', { used: d.used }) }, fill)));
}

// ---------- verdicts ----------
function gateBadge(labelKey, state) {
  const cls = state === 'pass' ? 'badge--pass' : state === 'fail' ? 'badge--fail' : 'badge--pending';
  const word = state === 'pass' ? 'console.proposals.gate.pass' : state === 'fail' ? 'console.proposals.gate.fail' : 'console.proposals.gate.waiting';
  return el('span', { class: `badge ${cls}`, text: `${t(labelKey)}: ${t(word)}` });
}

/** Why Approve is disabled for this proposal (null when it may be approved). */
export function blockReason(p) {
  if (p.status !== 'pending') return t(`console.proposals.status.${p.status === 'committed' ? 'committed' : 'rejected'}`);
  if (p.expired) return t('console.approve.error.expired');
  if (!p.gate?.ready) return p.gate?.roleSqlNeeded && !p.gate?.roleSqlOk && p.gate.security === 'pass' ? verdictReason(p) : t('console.approve.disabled');
  return null;
}

/** Which explicit-security-verdict flag applies (D-018 role SQL, F38 migrations, F36 server-API JS). */
function verdictReason(p) {
  if (p.flags?.sql?.length || p.flags?.sqlDeleted?.length) return t('console.proposals.flag.sql');
  if (p.flags?.serverApi?.length) return t('console.proposals.flag.serverapi');
  if (p.flags?.migrations?.length) return t('console.proposals.flag.migration');
  return t('console.approve.disabled');
}

function flagNotes(p) {
  const out = [];
  if (p.flags?.sql?.length || p.flags?.sqlDeleted?.length) out.push(el('p', { class: 'proposal__flag', text: t('console.proposals.flag.sql') }));
  else if (p.flags?.migrations?.length) out.push(el('p', { class: 'proposal__flag', text: t('console.proposals.flag.migration') }));
  if (p.flags?.serverApi?.length) out.push(el('p', { class: 'proposal__flag', text: t('console.proposals.flag.serverapi') }));
  if (p.flags?.externalOrigins?.length) out.push(el('p', { class: 'proposal__flag', text: t('console.proposals.flag.origins', { origins: p.flags.externalOrigins.join(', ') }) }));
  return out;
}

// ---------- list ----------
export async function renderProposals(main, { navigate }) {
  clear(main);
  const h = el('h1', { text: t('console.proposals.title') });
  main.append(h, el('p', { class: 'text-2', text: t('console.proposals.subtitle') }));
  const loading = el('p', { role: 'status', text: t('console.proposals.loading') });
  main.append(loading);
  focusFirst(h);
  const r = await api('/api/proposals');
  loading.remove();
  if (!r.ok) {
    main.append(el('p', { class: 'banner banner--error', role: 'alert', text: t(r.error === 'offline' ? 'console.offline' : 'console.proposals.error') }),
      el('button', { type: 'button', class: 'btn', text: t('console.proposals.title'), onclick: () => renderProposals(main, { navigate }) }));
    return;
  }
  const { proposals = [], recent = [], deploys } = r.data;
  main.append(deployBanner(deploys));
  if (!proposals.length) {
    main.append(el('div', { class: 'empty' },
      el('h2', { text: t('console.proposals.empty.title') }),
      el('p', { text: t('console.proposals.empty.body') }),
      el('a', { class: 'btn', href: '/agents', 'data-route': '', text: t('console.proposals.empty.cta') })));
  } else {
    const selected = new Set();
    const list = el('ul', { class: 'proposals', role: 'list' });
    const count = el('span', { 'aria-live': 'polite' });
    const reason = el('span', { class: 'text-3', id: 'cc-approve-reason' });
    const approve = el('button', { type: 'button', class: 'btn btn--primary', 'aria-describedby': 'cc-approve-reason' });
    const refresh = () => {
      const chosen = proposals.filter((p) => selected.has(p.id));
      count.textContent = t('console.proposals.selected', { count: chosen.length });
      const blocked = chosen.map(blockReason).find(Boolean);
      const files = chosen.reduce((n, p) => n + p.files.length, 0);
      let why = null;
      if (!chosen.length) why = t('console.approve.disabled');
      else if (blocked) why = blocked;
      else if (files > 20) why = t('console.approve.error.toomany');
      else {
        const paths = chosen.flatMap((p) => p.files.map((f) => f.path.toLowerCase()));
        if (new Set(paths).size !== paths.length) why = t('console.approve.error.samefile');
      }
      approve.textContent = chosen.length > 1 ? t('console.approve.cta.many', { count: chosen.length }) : t('console.approve.cta');
      approve.setAttribute('aria-disabled', why ? 'true' : 'false');
      reason.textContent = why ?? '';
      approve.onclick = why ? null : () => openApprove(chosen, deploys, () => renderProposals(main, { navigate }), navigate);
    };
    for (const p of proposals) {
      const title = p.summary.split('\n')[0].slice(0, 140);
      const check = el('input', { type: 'checkbox', class: 'proposal__check', id: `cc-sel-${p.id}`, 'aria-label': t('console.proposals.select', { title }) });
      check.addEventListener('change', () => { if (check.checked) selected.add(p.id); else selected.delete(p.id); refresh(); });
      const status = blockReason(p) ? (p.gate?.security === 'fail' || p.gate?.qa === 'fail' ? 'blocked' : 'pending') : 'ready';
      list.append(el('li', { class: 'proposal' },
        el('div', { class: 'proposal__head' }, check,
          el('div', {},
            el('h2', { class: 'proposal__title' }, el('a', { href: `/proposals/${encodeURIComponent(p.id)}`, 'data-route': '', text: title })),
            el('p', { class: 'proposal__meta', text: `${t('console.proposals.from', { name: p.agent })} · ${t('console.proposals.files', { count: p.files.length })} · ${t(`console.proposals.status.${status}`)}${p.deploys ? '' : ` · ${t('console.approve.confirm.nodeploy')}`}` }))),
        el('div', { class: 'proposal__verdicts' }, gateBadge('console.proposals.gate.security', p.gate?.security), gateBadge('console.proposals.gate.qa', p.gate?.qa)),
        ...flagNotes(p)));
    }
    main.append(list, el('div', { class: 'approve-bar glass' }, el('div', {}, count, el('br'), reason), approve));
    refresh();
  }
  if (recent.length) {
    main.append(el('details', {}, el('summary', { text: `${t('console.proposals.status.committed')} / ${t('console.proposals.status.rejected')}` }),
      el('ul', {}, recent.map((p) => el('li', {},
        el('a', { href: `/proposals/${encodeURIComponent(p.id)}`, 'data-route': '', text: p.summary.split('\n')[0].slice(0, 140) }),
        ` · ${p.agent} · ${t(`console.proposals.status.${p.status === 'committed' ? 'committed' : 'rejected'}`)}${p.commitSha ? ` · ${p.commitSha.slice(0, 7)}` : ''}`)))));
  }
}

// ---------- detail ----------
function renderDiff(file, oldText, exists) {
  const newText = file.action === 'delete' ? '' : file.content ?? '';
  const lines = diffLines(exists ? oldText : '', newText);
  const c = countChanges(lines);
  const tag = file.action === 'create' ? t('console.diff.new') : file.action === 'delete' ? t('console.diff.deleted') : t('console.diff.summary', { added: c.added, removed: c.removed });
  const body = el('div', { class: 'diff__body', role: 'table', 'aria-label': t('console.diff.file', { path: file.path }) });
  const row = (l) => el('div', { class: `diff__line diff__line--${l.type}`, role: 'row' },
    el('span', { class: 'diff__num', role: 'cell', text: String(l.type === 'del' ? l.oldNo : l.newNo ?? '') }),
    el('span', { class: 'diff__mark', role: 'cell' }, el('span', { class: 'visually-hidden', text: l.type === 'add' ? t('console.diff.line.added') : l.type === 'del' ? t('console.diff.line.removed') : t('console.diff.context') })),
    el('span', { role: 'cell', text: l.text }));
  const parts = withContext(lines, 3);
  for (const part of parts) {
    if (part.kind === 'line') body.append(row(part.line));
    else {
      const btn = el('button', { type: 'button', class: 'btn btn--ghost', text: `${t('console.diff.expand')} (${part.lines.length})` });
      const holder = el('div', { class: 'diff__line diff__line--hunk', role: 'row' }, el('span', { role: 'cell' }), el('span', { role: 'cell' }), el('span', { role: 'cell' }, btn));
      btn.addEventListener('click', () => { holder.replaceWith(...part.lines.map(row)); });
      body.append(holder);
    }
  }
  return { node: el('section', { class: 'diff' }, el('h3', { class: 'diff__file' }, el('span', { text: file.path }), el('span', { class: 'badge', text: tag })), body), counts: c };
}

export async function renderProposal(main, id, { navigate }) {
  clear(main);
  const back = el('a', { class: 'btn btn--ghost', href: '/proposals', 'data-route': '', text: t('console.nav.back') });
  const h = el('h1', { text: t('console.proposals.id', { id }) });
  main.append(back, h);
  focusFirst(h);
  const r = await api(`/api/proposals?id=${encodeURIComponent(id)}`);
  if (!r.ok) {
    main.append(el('p', { class: 'banner banner--error', role: 'alert', text: r.status === 404 ? t('console.proposals.error') : t(keyFor(r.error)) }));
    return;
  }
  const { proposal: p, deploys } = r.data;
  h.textContent = p.summary.split('\n')[0].slice(0, 140);
  main.append(
    el('p', { class: 'proposal__meta', text: `${t('console.proposals.id', { id: p.id })} · ${t('console.proposals.from', { name: p.agent })} · ${t('console.proposals.files', { count: p.files.length })}` }),
    el('p', { class: 'msg', text: p.summary }),
    el('div', { class: 'proposal__verdicts' }, gateBadge('console.proposals.gate.security', p.gate?.security), gateBadge('console.proposals.gate.qa', p.gate?.qa)),
    ...flagNotes(p));
  const flaggedLines = [...(p.flags?.sql ?? []), ...(p.flags?.serverApi ?? [])].slice(0, 40);
  if (flaggedLines.length) {
    main.append(el('ul', { class: 'text-3' }, flaggedLines.map((f) => el('li', {}, el('code', { text: `${f.path}:${f.line}` }), ` ${f.text}`))));
  }
  const notes = [['console.proposals.gate.security', p.reviews?.security], ['console.proposals.gate.qa', p.reviews?.qa]].filter(([, rv]) => rv?.notes);
  if (notes.length) {
    main.append(el('details', {}, el('summary', { text: t('console.proposals.gate.notes') }),
      ...notes.map(([k, rv]) => el('div', { class: 'card' }, el('h3', { text: `${t(k)}: ${rv.verdict}` }), el('p', { class: 'msg', text: rv.notes })))));
  }
  main.append(el('h2', { text: t('console.diff.title') }));
  const diffs = el('div', { 'aria-busy': 'true' });
  main.append(diffs);
  let added = 0;
  let removed = 0;
  for (const f of p.files) {
    const cur = f.action === 'create' ? { ok: true, data: { exists: false, content: '' } } : await api(`/api/file?path=${encodeURIComponent(f.path)}`);
    if (!cur.ok) { diffs.append(el('p', { class: 'banner banner--error', role: 'alert', text: `${f.path}: ${t(keyFor(cur.error))}` })); continue; }
    const d = renderDiff(f, cur.data.content ?? '', !!cur.data.exists);
    added += d.counts.added;
    removed += d.counts.removed;
    diffs.append(d.node);
  }
  diffs.setAttribute('aria-busy', 'false');
  stats.set(p.id, { added, removed });

  if (p.status === 'pending') {
    const why = blockReason(p);
    const reason = el('span', { class: 'text-3', id: 'cc-approve-reason', text: why ?? '' });
    const approve = el('button', { type: 'button', class: 'btn btn--primary', text: t('console.approve.cta'), 'aria-disabled': why ? 'true' : 'false', 'aria-describedby': 'cc-approve-reason' });
    if (!why) approve.addEventListener('click', () => openApprove([p], deploys, () => renderProposal(main, id, { navigate }), navigate));
    const reject = el('button', { type: 'button', class: 'btn btn--destructive', text: t('console.approve.reject'), onclick: () => openReject(p, () => navigate('/proposals')) });
    main.append(el('div', { class: 'approve-bar glass' }, reason, el('div', { class: 'row' }, reject, approve)));
  } else if (p.commitSha) {
    main.append(el('p', { class: 'banner', text: `${t('console.proposals.status.committed')} · ${p.commitSha.slice(0, 7)}` }));
  }
}

// ---------- dialogs ----------
function dialogShell(titleId, ...content) {
  const dlg = el('dialog', { class: 'dialog glass', 'aria-labelledby': titleId }, el('div', { class: 'dialog__body' }, ...content));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export function openApprove(chosen, deploys, onDone, navigate) {
  const opener = document.activeElement;
  const files = chosen.reduce((n, p) => n + p.files.length, 0);
  const willDeploy = chosen.some((p) => p.deploys);
  const known = chosen.every((p) => stats.has(p.id));
  const added = chosen.reduce((n, p) => n + (stats.get(p.id)?.added ?? 0), 0);
  const removed = chosen.reduce((n, p) => n + (stats.get(p.id)?.removed ?? 0), 0);
  const state = deploys?.state ?? 'normal';

  const errBox = el('p', { class: 'banner banner--error', role: 'alert', hidden: true });
  const code = el('input', { class: 'input input--code', id: 'cc-approve-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', required: true, 'aria-describedby': 'cc-approve-code-hint' });
  code.addEventListener('input', () => { code.value = code.value.replace(/\D/g, '').slice(0, 6); });
  const ack = el('input', { type: 'checkbox', id: 'cc-approve-ack' });
  const phrase = el('input', { class: 'input', id: 'cc-approve-phrase', type: 'text', autocomplete: 'off', spellcheck: 'false' });
  const confirm = el('button', { type: 'submit', class: 'btn btn--primary', text: t('console.approve.confirm.cta') });
  const cancel = el('button', { type: 'button', class: 'btn', text: t('console.approve.confirm.cancel') });

  const form = el('form', { method: 'dialog', novalidate: true },
    el('h2', { id: 'cc-approve-title', text: t('console.approve.confirm.title') }),
    el('p', { text: t('console.approve.confirm.body', { count: files }) }),
    known ? el('p', { class: 'text-2', text: t('console.approve.confirm.summary', { files, added, removed }) }) : null,
    el('p', { class: willDeploy && state !== 'normal' ? 'banner' : 'text-2', text: willDeploy ? t('console.approve.confirm.deploy', { used: (deploys?.used ?? 0) + 1 }) : t('console.approve.confirm.nodeploy') }),
    willDeploy && state === 'warning' ? el('label', { class: 'row' }, ack, t('console.deploys.warn.ack')) : null,
    willDeploy && state === 'stop' ? el('div', { class: 'field' },
      el('p', { class: 'banner banner--error', text: t('console.deploys.stop') }),
      el('label', { class: 'field__label', for: 'cc-approve-phrase', text: t('console.deploys.override.phrase', { phrase: deploys.overridePhrase }) }), phrase) : null,
    el('div', { class: 'field' },
      el('label', { class: 'field__label', for: 'cc-approve-code', text: t('console.approve.code.label') }),
      el('p', { class: 'field__hint', id: 'cc-approve-code-hint', text: t('console.approve.code.hint') }), code),
    errBox,
    el('div', { class: 'dialog__actions' }, cancel, confirm));
  const dlg = dialogShell('cc-approve-title', form);
  code.focus();
  const close = () => { dlg.close(); opener?.focus?.(); };
  cancel.addEventListener('click', close);
  const showErr = (msg) => { errBox.textContent = msg; errBox.hidden = false; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    if (!/^\d{6}$/.test(code.value)) { showErr(t('console.mfa.error.code')); code.focus(); return; }
    if (willDeploy && state === 'warning' && !ack.checked) { showErr(t('console.deploys.warn')); ack.focus(); return; }
    if (willDeploy && state === 'stop' && phrase.value !== deploys.overridePhrase) { showErr(t('console.deploys.override.error')); phrase.focus(); return; }
    confirm.disabled = true;
    cancel.disabled = true;
    confirm.setAttribute('aria-busy', 'true');
    confirm.textContent = t('console.approve.working');
    announce(t('console.approve.working'));
    const body = { proposalIds: chosen.map((p) => p.id), totpCode: code.value };
    if (willDeploy && state === 'warning') body.acknowledgeWarning = true;
    if (willDeploy && state === 'stop') body.overridePhrase = phrase.value;
    const r = await api('/api/proposal-approve', { method: 'POST', body });
    code.value = ''; // a TOTP code is single-use either way
    confirm.disabled = false;
    cancel.disabled = false;
    confirm.setAttribute('aria-busy', 'false');
    confirm.textContent = t('console.approve.confirm.cta');
    if (!r.ok) {
      const key = r.error === 'offline' ? 'console.approve.error.offline' : keyFor(r.error, 'approve', 'console.approve.error.generic');
      showErr(t(key, { minutes: r.data?.minutes ?? 15 }));
      (r.error === 'override_phrase_mismatch' ? phrase : code).focus();
      return;
    }
    // Success: replace the form with the result. Nothing in it comes from an agent.
    const sha = String(r.data.commitSha ?? '').slice(0, 7);
    const done = el('button', { type: 'button', class: 'btn btn--primary', text: t('console.approve.success.next') });
    const box = el('div', { role: 'status' },
      el('h2', { id: 'cc-approve-title', text: t('console.approve.success.title') }),
      el('p', { text: t('console.approve.success.body', { sha }) }),
      /^https:\/\/github\.com\//.test(r.data.url ?? '') ? el('p', {}, el('a', { href: r.data.url, target: '_blank', rel: 'noopener noreferrer', text: t('console.approve.success.view') })) : null,
      el('div', { class: 'dialog__actions' }, done));
    form.replaceWith(box);
    done.focus();
    announce(t('console.approve.success.title'));
    done.addEventListener('click', () => { dlg.close(); navigate('/proposals'); });
    dlg.addEventListener('close', () => onDone?.(), { once: true });
  });
}

export function openReject(p, onDone) {
  const opener = document.activeElement;
  const err = el('p', { class: 'banner banner--error', role: 'alert', hidden: true });
  const keep = el('button', { type: 'button', class: 'btn', text: t('console.approve.reject.keep') });
  const go = el('button', { type: 'button', class: 'btn btn--destructive', text: t('console.approve.reject.confirm') });
  const dlg = dialogShell('cc-reject-title',
    el('h2', { id: 'cc-reject-title', text: t('console.approve.reject.title') }),
    el('p', { text: t('console.approve.reject.body') }), err,
    el('div', { class: 'dialog__actions' }, keep, go));
  keep.focus(); // the safe choice is the default
  keep.addEventListener('click', () => { dlg.close(); opener?.focus?.(); });
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await api('/api/proposal-reject', { method: 'POST', body: { proposalId: p.id } });
    go.disabled = false;
    if (!r.ok) { err.textContent = t(keyFor(r.error)); err.hidden = false; return; }
    dlg.close();
    announce(t('console.proposals.status.rejected'));
    onDone();
  });
}
