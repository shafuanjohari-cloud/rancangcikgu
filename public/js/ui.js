// Pembantu DOM kecil. Semua teks dimasukkan sebagai textContent, jadi data pengguna
// tidak boleh menyuntik HTML/skrip.

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') node.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') node[k] = !!v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function mount(target, ...children) {
  target.replaceChildren();
  append(target, children);
}

export function toast(message, kind = 'ok') {
  const box = document.getElementById('toasts');
  const t = el('div', { class: `toast toast-${kind}`, role: 'status' }, message);
  box.append(t);
  setTimeout(() => t.classList.add('hide'), 3500);
  setTimeout(() => t.remove(), 4000);
}

/** Bungkus tindakan async: lumpuhkan butang, papar ralat sebagai toast. */
export async function busy(button, fn) {
  if (button) button.disabled = true;
  try {
    return await fn();
  } catch (e) {
    toast(e.message || 'Ralat', 'err');
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}

export function field(label, input, hint) {
  return el('label', { class: 'field' }, el('span', { class: 'field-label' }, label), input, hint ? el('small', { class: 'hint' }, hint) : null);
}

export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form).entries()) out[k] = v;
  return out;
}

export function card(title, ...children) {
  return el('section', { class: 'card' }, title ? el('h2', {}, title) : null, ...children);
}

export function pageHeader(title, subtitle, ...actions) {
  return el(
    'header',
    { class: 'page-head' },
    el('div', {}, el('h1', {}, title), subtitle ? el('p', { class: 'muted' }, subtitle) : null),
    actions.length ? el('div', { class: 'actions' }, ...actions) : null
  );
}

export function empty(message, ...actions) {
  return el('div', { class: 'empty' }, el('p', {}, message), ...actions);
}

export const DAY_NAMES = ['', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'];
const MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function dayOf(iso) {
  const wd = new Date(iso + 'T00:00:00Z').getUTCDay();
  return DAY_NAMES[wd === 0 ? 7 : wd];
}

export function rm(cents) {
  return 'RM' + (cents / 100).toFixed(2);
}

export function confirmDialog(message) {
  return window.confirm(message);
}
