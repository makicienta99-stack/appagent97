import { initPage } from '../lib/app-shell.js';
import { $, el, clear, errorState } from '../lib/dom.js';
import { t, has, onLangChange } from '../lib/i18n.js';

await initPage({ titleKey: 'resources.title', nav: 'public' });
const root = $('#root');
let items = null;

const titleOf = (r) => (has(`resources.${r.id}.title`) ? t(`resources.${r.id}.title`) : has(`resources.${r.id}`) ? t(`resources.${r.id}`) : r.label || r.id);
const descOf = (r) => (has(`resources.${r.id}.desc`) ? t(`resources.${r.id}.desc`) : '');

function link(r) {
  const title = titleOf(r);
  const desc = descOf(r);
  const attrs = { class: 'list-row', href: r.href };
  if (r.external) Object.assign(attrs, { target: '_blank', rel: 'noopener noreferrer' });
  return el('li', null, el('a', attrs, el('span', { class: 'list-row__main' }, el('span', { class: 'list-row__title' }, title), desc && el('span', { class: 'list-row__sub' }, desc)),
    r.external ? el('span', { class: 'visually-hidden' }, t('resources.link.external', { label: '' }).trim()) : null,
    r.external ? el('span', { 'aria-hidden': 'true' }, '↗') : null));
}

function render() {
  clear(root); root.setAttribute('aria-busy', 'false');
  if (!items) return;
  if (!items.length) { root.append(el('p', { class: 'text-2' }, t('resources.empty'))); return; }
  for (const [group, key] of [['docs', 'resources.docs'], ['links', 'resources.links']]) {
    const rows = items.filter((r) => r.group === group);
    if (!rows.length) continue;
    const id = `res-${group}`;
    root.append(el('section', { 'aria-labelledby': id }, el('div', { class: 'section-title' }, el('h2', { id }, t(key))), el('ul', { class: 'list' }, rows.map(link))));
  }
}

async function load() {
  clear(root); root.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch('/data/resources.json', { credentials: 'same-origin' });
    if (!res.ok) throw new Error(String(res.status));
    items = await res.json();
    render();
  } catch {
    items = null; clear(root); root.setAttribute('aria-busy', 'false');
    root.append(errorState({ titleKey: 'error.generic.title', bodyKey: 'resources.error', onRetry: load }));
  }
}
onLangChange(() => { if (items) render(); });
await load();
