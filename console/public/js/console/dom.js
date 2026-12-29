// DOM helpers for the console. Text always goes in as text nodes / textContent: agent output and file contents
// are untrusted, and innerHTML is never used (CSP + XSS: the session token lives in this origin's storage).

/** el('p', { class: 'x', text: 'hi', onclick: fn, 'aria-label': 'y', hidden: true }, child, 'text') */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (node) => { while (node.firstChild) node.firstChild.remove(); return node; };

let politeTimer;
/** Screen-reader announcement through the persistent live regions in index.html. */
export function announce(message, politeness = 'polite') {
  const region = document.getElementById(politeness === 'assertive' ? 'cc-alert' : 'cc-status');
  if (!region) return;
  region.textContent = '';
  clearTimeout(politeTimer);
  politeTimer = setTimeout(() => { region.textContent = message; }, 50);
}

/** Move focus to a heading or region after a view change (it gets tabindex=-1 if needed). */
export function focusFirst(node) {
  if (!node) return;
  if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
  node.focus({ preventScroll: false });
}
