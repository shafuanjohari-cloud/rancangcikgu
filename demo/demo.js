// Jalur "Versi demo", masuk pantas, set semula data dan pratonton cetakan.
import { api, resetDemo, DEMO_EMAIL, DEMO_PASSWORD } from './api.js';
import { refreshMe, go } from './app.js';
import { el, toast } from './ui.js';

const bar = el(
  'div',
  { class: 'demo-bar', role: 'note' },
  el('span', {}, el('strong', {}, 'Versi demo.'), ` Data contoh disimpan dalam pelayar ini sahaja. Akaun demo: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`),
  el('span', { class: 'demo-actions' },
    el('button', { class: 'btn btn-sm demo-btn', onclick: login }, 'Masuk sebagai demo'),
    el('button', { class: 'btn btn-sm demo-btn', onclick: reset }, 'Set semula data')
  )
);
document.body.prepend(bar);

async function login() {
  await api.post('/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
  await refreshMe();
  go('#/');
}

async function reset() {
  resetDemo();
  await refreshMe();
  toast('Data demo diset semula.');
  go('#/');
}

// Pelayar dalam bingkai artifak tidak membenarkan window.print(): papar pratonton cetakan.
const close = el('button', { class: 'btn btn-primary preview-close', onclick: () => document.body.classList.remove('print-preview') }, 'Tutup pratonton cetakan');
document.body.append(close);
window.rcPrint = () => {
  document.body.classList.add('print-preview');
  window.scrollTo(0, 0);
  toast('Pratonton cetakan. Dalam sistem sebenar, ini dicetak terus atau disimpan sebagai PDF.');
};
window.addEventListener('keydown', (e) => e.key === 'Escape' && document.body.classList.remove('print-preview'));
window.addEventListener('hashchange', () => document.body.classList.remove('print-preview'));
