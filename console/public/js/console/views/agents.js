// Agents list and agent detail + chat (ux-flows §10, docs/04 §3). Agent text is untrusted: textContent only.
import { el, clear, announce, focusFirst } from '../dom.js';
import { t } from '../i18n.js';
import { api, streamChat } from '../api.js';
import { keyFor } from '../errors.js';
import { markActive } from '../idle.js';

let agentsCache = null;

async function loadAgents() {
  if (agentsCache) return { ok: true, agents: agentsCache };
  const r = await api('/api/agents');
  if (!r.ok || !Array.isArray(r.data?.agents)) return { ok: false, error: r.error };
  agentsCache = r.data.agents;
  return { ok: true, agents: agentsCache };
}

const displayName = (a) => (a.firstName ? `${a.firstName} (${a.name})` : a.name);
const modelBadge = (a) => el('span', { class: `badge badge--${['opus', 'sonnet', 'haiku'].includes(a.modelFamily) ? a.modelFamily : 'pending'}`, text: t('console.agent.model', { model: a.modelFamily ?? a.model }) });

export async function renderAgents(main, { navigate }) {
  clear(main);
  const h = el('h1', { text: t('console.agents.title') });
  main.append(h, el('p', { class: 'text-2', text: t('console.agents.subtitle') }));
  const loading = el('p', { role: 'status', text: t('console.agents.loading') });
  main.append(loading);
  focusFirst(h);
  const r = await loadAgents();
  loading.remove();
  if (!r.ok) {
    main.append(el('p', { class: 'banner banner--error', role: 'alert', text: t(r.error === 'offline' ? 'console.offline' : 'console.agents.error') }),
      el('button', { type: 'button', class: 'btn', text: t('console.nav.agents'), onclick: () => renderAgents(main, { navigate }) }));
    return;
  }
  if (!r.agents.length) { main.append(el('p', { class: 'empty', text: t('console.agents.empty') })); return; }
  const grid = el('ul', { class: 'agent-grid', role: 'list' });
  for (const a of r.agents) {
    grid.append(el('li', {}, el('button', {
      // No aria-label: the accessible name is the visible text (WCAG 2.5.3 label in name; axe label-content-name-mismatch).
      type: 'button', class: 'agent-card',
      onclick: () => navigate(`/agents/${encodeURIComponent(a.name)}`),
    },
    el('span', { class: 'agent-card__head' }, el('span', { class: 'agent-card__name', text: displayName(a) }), modelBadge(a)),
    el('span', { class: 'agent-card__role', text: a.description ?? '' }),
    a.personality ? el('span', { class: 'agent-card__persona', text: a.personality }) : null)));
  }
  main.append(grid);
}

function knowledgeList(a) {
  const files = [...(a.knowledge?.docs ?? []).map((f) => ({ ...f, dir: 'docs' })), ...(a.knowledge?.examples ?? []).map((f) => ({ ...f, dir: 'examples' }))];
  if (!files.length) return el('p', { class: 'text-3', text: t('console.agent.knowledge.empty') });
  return el('details', {},
    el('summary', { 'aria-label': t('console.agent.knowledge.toggle', { name: displayName(a) }) },
      `${t('console.agent.knowledge')} (${t('console.agent.knowledge.count', { count: files.length })})`),
    el('ul', {}, files.map((f) => el('li', {}, el('code', { text: `${f.dir}/${f.file}` }), f.title ? ` ${f.title}` : ''))));
}

// ---- chat history (sessionStorage, per agent, cleared on sign-out) ----
const histKey = (name) => `cc.chat.${name}`;
const jobKey = (name) => `cc.job.${name}`;
function loadHistory(name) {
  try { const v = JSON.parse(sessionStorage.getItem(histKey(name)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveHistory(name, h) {
  try { sessionStorage.setItem(histKey(name), JSON.stringify(h.slice(-38))); } catch { /* storage full: history stays in memory */ }
}

/** The history the server accepts: alternating user/assistant, starting with user (validateMessages). */
export function trimHistory(h, max = 38) {
  let out = h.slice(-max);
  while (out.length && out[0].role !== 'user') out = out.slice(1);
  return out;
}

export async function renderAgent(main, name, { navigate }) {
  clear(main);
  const r = await loadAgents();
  const a = r.ok ? r.agents.find((x) => x.name === name) : null;
  if (!a) {
    const h = el('h1', { text: t('console.agents.title') });
    main.append(h, el('p', { class: 'banner banner--error', role: 'alert', text: t(r.ok ? 'console.agent.notfound' : 'console.agents.error') }),
      el('button', { type: 'button', class: 'btn', text: t('console.nav.back'), onclick: () => navigate('/agents') }));
    focusFirst(h);
    return;
  }
  const who = displayName(a);
  const side = el('aside', { class: 'console-split__side card stack', 'aria-label': who },
    el('div', { class: 'row' }, el('h2', { text: who }), modelBadge(a)),
    el('h3', { class: 'text-3', text: t('console.agent.role') }), el('p', { text: a.description ?? '' }),
    a.personality ? el('h3', { class: 'text-3', text: t('console.agent.personality') }) : null,
    a.personality ? el('p', { text: a.personality }) : null,
    knowledgeList(a));
  const h = el('h1', { text: t('console.chat.title', { name: who }) });
  const chat = buildChat(a, who, navigate);
  main.append(
    el('button', { type: 'button', class: 'btn btn--ghost', text: t('console.nav.back'), onclick: () => navigate('/agents') }),
    el('div', { class: 'console-split' }, side, el('section', { 'aria-labelledby': 'cc-chat-h' }, Object.assign(h, { id: 'cc-chat-h' }), chat.node)));
  focusFirst(h);
  chat.resumeJob();
}

function buildChat(a, who, navigate) {
  let history = loadHistory(a.name);
  let controller = null;
  let polling = null;

  const log = el('div', { class: 'chat', role: 'log', 'aria-live': 'polite', 'aria-label': t('console.chat.log', { name: who }) });
  const empty = el('p', { class: 'empty', text: t('console.chat.empty', { name: who }) });
  const textarea = el('textarea', { class: 'textarea', id: 'cc-chat-input', rows: '3', 'aria-describedby': 'cc-chat-hint cc-chat-err' });
  const hint = el('p', { class: 'field__hint', id: 'cc-chat-hint', text: t('console.chat.input.hint') });
  const err = el('p', { class: 'field__error', id: 'cc-chat-err', role: 'alert' });
  const send = el('button', { type: 'submit', class: 'btn btn--primary', text: t('console.chat.send') });
  const stop = el('button', { type: 'button', class: 'btn', text: t('console.chat.stop'), hidden: true });
  const longTask = el('input', { type: 'checkbox', id: 'cc-chat-job' });
  const form = el('form', { class: 'chat-form', novalidate: true },
    el('div', { class: 'field' }, el('label', { class: 'field__label', for: 'cc-chat-input', text: t('console.chat.input') }), hint, textarea, err,
      el('label', { class: 'row' }, longTask, t('console.chat.job.toggle'))),
    el('div', { class: 'stack' }, send, stop));

  const setError = (msg) => { err.textContent = msg ?? ''; err.parentElement.classList.toggle('field--error', !!msg); };
  const bubble = (role, text, extra = '') => {
    empty.remove();
    const body = el('span', { text });
    const node = el('div', { class: `msg msg--${role === 'user' ? 'user' : 'agent'} ${extra}`.trim() },
      el('span', { class: 'msg__who', text: role === 'user' ? t('console.chat.you') : who }), body);
    log.append(node);
    node.scrollIntoView({ block: 'end', behavior: 'smooth' });
    return { node, body };
  };
  const note = (text, error = false) => {
    const n = el('div', { class: `msg msg--agent${error ? ' msg--error' : ''}`, role: error ? 'alert' : null }, el('span', { text }));
    log.append(n);
    return n;
  };
  const proposalCard = (p) => {
    log.append(el('div', { class: 'msg msg--agent card' },
      el('span', { class: 'msg__who', text: t('console.chat.proposal.new', { name: who, count: p.files?.length ?? p.files ?? 0 }) }),
      el('span', { text: p.summary ?? '' }), ' ',
      el('a', { href: `/proposals/${encodeURIComponent(p.id)}`, class: 'btn btn--ghost', 'data-route': '', text: t('console.chat.proposal.review') })));
  };

  for (const m of history) bubble(m.role, m.content);
  if (!history.length) log.append(empty);

  const setBusy = (on, stoppable = true) => {
    send.disabled = on;
    send.setAttribute('aria-busy', on ? 'true' : 'false');
    send.textContent = t(on ? 'console.chat.sending' : 'console.chat.send');
    stop.hidden = !on || !stoppable;
    // While text streams, the log stays quiet; one "finished" announcement replaces per-token chatter.
    log.setAttribute('aria-live', on ? 'off' : 'polite');
    log.setAttribute('aria-busy', on ? 'true' : 'false');
  };

  const finish = ({ userText, replyText, proposals, status, errorCode }) => {
    const ok = !errorCode && (replyText.trim() || proposals.length);
    if (ok) {
      const tail = proposals.map((p) => `[proposal ${p.id}: ${p.summary ?? ''}]`).join('\n');
      history.push({ role: 'user', content: userText }, { role: 'assistant', content: [replyText.trim(), tail].filter(Boolean).join('\n\n') });
      history = trimHistory(history);
      saveHistory(a.name, history);
      textarea.value = '';
      announce(status === 'stopped' ? t('console.chat.stopped') : t('console.chat.done', { name: who }));
    } else {
      // Nothing usable came back: drop the turn, keep the text so the leader can send it again.
      textarea.value = userText;
      if (status === 'stopped') announce(t('console.chat.stopped'));
    }
    if (status === 'time_limit') note(t('console.chat.warn.time'));
    if (status === 'cut_off') note(t('console.chat.warn.cutoff'));
    if (errorCode) {
      const key = keyFor(errorCode, 'chat', 'console.chat.error.generic');
      note(t(key, { name: who }), true);
    }
    return ok;
  };

  async function runStream(userText) {
    const messages = [...history, { role: 'user', content: userText }];
    const { node, body } = bubble('assistant', '', 'msg--streaming');
    let reply = '';
    const proposals = [];
    let status = null;
    let errorCode = null;
    controller = new AbortController();
    const r = await streamChat({ agent: a.name, messages }, (event, data) => {
      markActive();
      if (event === 'text' && typeof data?.delta === 'string') { reply += data.delta; body.textContent = reply; }
      else if (event === 'proposal' && data?.id) { proposals.push(data); proposalCard(data); }
      else if (event === 'proposal_rejected') note(t('console.chat.proposal.rejected'), true);
      else if (event === 'review' && data?.verdict) note(t('console.chat.review.recorded', { verdict: data.verdict }));
      else if (event === 'error') errorCode = data?.code ?? 'generic';
      else if (event === 'done') status = data?.status ?? null;
    }, controller.signal);
    controller = null;
    node.classList.remove('msg--streaming');
    if (!r.ok && r.error === 'aborted') status = 'stopped';
    else if (!r.ok) errorCode = r.error;
    else if (!status) errorCode = 'generic'; // stream ended without `done`: treat as a partial stream
    if (!reply) node.remove();
    return finish({ userText, replyText: reply, proposals, status, errorCode });
  }

  async function pollJob(jobId, userText, bubbleRef) {
    const { node, body } = bubbleRef ?? bubble('assistant', '', 'msg--streaming');
    const seen = new Set();
    const proposals = [];
    let delay = 3000;
    return new Promise((resolve) => {
      const step = async () => {
        const r = await api(`/api/job-status?id=${encodeURIComponent(jobId)}`);
        if (r.ok && r.data?.job) {
          const j = r.data.job;
          markActive();
          if (j.partialText) body.textContent = j.partialText;
          for (const p of j.proposals ?? []) if (!seen.has(p.id)) { seen.add(p.id); proposals.push(p); proposalCard(p); }
          if (j.status === 'done' || j.status === 'failed') {
            polling = null;
            node.classList.remove('msg--streaming');
            sessionStorage.removeItem(jobKey(a.name));
            const status = j.result?.status ?? null;
            const errorCode = j.status === 'failed' ? 'job_failed' : null; // not_started, timed_out, agent errors
            if (!j.partialText) node.remove();
            if (errorCode === 'job_failed') note(t('console.chat.job.failed'), true);
            resolve(finish({ userText, replyText: j.partialText ?? '', proposals, status, errorCode: errorCode === 'job_failed' ? null : errorCode }));
            return;
          }
          delay = 3000;
        } else if (r.status === 404 || r.status === 401 || r.status === 403) {
          polling = null;
          sessionStorage.removeItem(jobKey(a.name));
          node.classList.remove('msg--streaming');
          resolve(finish({ userText, replyText: '', proposals, status: null, errorCode: r.error }));
          return;
        } else {
          delay = Math.min(delay * 2, 30000); // offline or a hiccup: back off, keep the job
        }
        polling = setTimeout(step, delay);
      };
      polling = setTimeout(step, 1500);
    });
  }

  async function runJob(userText) {
    const messages = [...history, { role: 'user', content: userText }];
    const r = await api('/api/agent-job-start', { method: 'POST', body: { agent: a.name, messages } });
    if (!r.ok || !r.data?.jobId) return finish({ userText, replyText: '', proposals: [], status: null, errorCode: r.error });
    try { sessionStorage.setItem(jobKey(a.name), JSON.stringify({ id: r.data.jobId, userText })); } catch { /* ignore */ }
    note(t('console.chat.job.running', { name: who }));
    return pollJob(r.data.jobId, userText);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (controller || polling) return;
    const text = textarea.value.trim();
    if (!text) { setError(t('console.chat.error.empty')); textarea.focus(); return; }
    if (!navigator.onLine) { setError(t('console.chat.error.offline')); return; }
    setError(null);
    bubble('user', text);
    setBusy(true, !longTask.checked);
    announce(t('console.chat.thinking', { name: who }));
    const ok = longTask.checked ? await runJob(text) : await runStream(text);
    if (!ok) removeLastUser(log);
    setBusy(false);
    textarea.focus();
  });
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
  });
  stop.addEventListener('click', () => { controller?.abort(); });

  return {
    node: el('div', {}, log, form),
    resumeJob() {
      // A long task survives a page reload: pick the job up again from sessionStorage.
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(jobKey(a.name)) ?? 'null'); } catch { /* ignore */ }
      if (!saved?.id || !/^[a-f0-9]{32}$/.test(saved.id)) return;
      bubble('user', saved.userText ?? '');
      setBusy(true, false);
      pollJob(saved.id, saved.userText ?? '').then(() => setBusy(false));
    },
  };
}

/** Remove the last user bubble after a failed turn (its text is back in the textarea). */
function removeLastUser(log) {
  const users = log.querySelectorAll('.msg--user');
  users[users.length - 1]?.remove();
}
