import { api } from './api.js';
import { el, mount } from './ui.js';
import { landingView, loginView, registerView } from './views/public.js';
import { dashboardView } from './views/dashboard.js';
import { kurikulumView, subjectView } from './views/kurikulum.js';
import { takwimView } from './views/takwim.js';
import { jadualView } from './views/jadual.js';
import { rptView } from './views/rpt.js';
import { rphView } from './views/rph.js';
import { langgananView, akaunView } from './views/akaun.js';
import { adminView } from './views/admin.js';

export const state = { user: null, appName: 'RancangCikgu', counts: {}, limits: {}, prices: null };

const NAV = [
  ['#/', 'Utama'],
  ['#/kurikulum', 'Kurikulum'],
  ['#/takwim', 'Takwim'],
  ['#/jadual', 'Jadual Waktu'],
  ['#/rpt', 'RPT'],
  ['#/rph', 'RPH'],
  ['#/langganan', 'Langganan'],
  ['#/akaun', 'Akaun'],
];

const ROUTES = {
  '/': dashboardView,
  '/kurikulum': kurikulumView,
  '/subjek': subjectView,
  '/takwim': takwimView,
  '/jadual': jadualView,
  '/rpt': rptView,
  '/rph': rphView,
  '/langganan': langgananView,
  '/akaun': akaunView,
  '/admin': adminView,
};
const PUBLIC_ROUTES = { '/': landingView, '/masuk': loginView, '/daftar': registerView };

export function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [p, q = ''] = raw.split('?');
  return { path: p || '/', params: new URLSearchParams(q) };
}

export function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

export async function refreshMe() {
  const me = await api.get('/api/me');
  state.user = me.user;
  state.appName = me.appName || state.appName;
  state.counts = me.counts || {};
  state.limits = me.limits || {};
  if (me.prices) state.prices = me.prices;
  document.title = state.appName;
  return me;
}

function shell(content, activePath) {
  const links = [...NAV];
  if (state.user.is_admin) links.push(['#/admin', 'Admin']);
  const nav = el(
    'nav',
    { class: 'nav', 'aria-label': 'Menu utama' },
    links.map(([href, label]) => {
      const path = href.slice(1);
      const active = path === activePath || (path === '/kurikulum' && activePath === '/subjek');
      return el('a', { href, class: active ? 'active' : '', 'aria-current': active ? 'page' : null }, label);
    })
  );
  const planBadge = el('span', { class: `badge ${state.user.plan === 'pro' ? 'badge-pro' : ''}` }, state.user.plan === 'pro' ? 'Pro' : 'Percuma');
  return el(
    'div',
    { class: 'shell' },
    el(
      'aside',
      { class: 'sidebar' },
      el('a', { href: '#/', class: 'brand' }, el('span', { class: 'brand-mark' }, 'R'), state.appName),
      nav,
      el('div', { class: 'sidebar-foot' }, el('div', { class: 'who' }, el('strong', {}, state.user.name), planBadge), el('button', { class: 'btn btn-ghost btn-sm', onclick: logout }, 'Log keluar'))
    ),
    el('main', { class: 'main', id: 'main' }, content)
  );
}

async function logout() {
  await api.post('/api/auth/logout').catch(() => {});
  state.user = null;
  go('#/');
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const root = document.getElementById('app');
  const { path, params } = parseHash();
  window.scrollTo(0, 0);

  if (!state.user) {
    const view = PUBLIC_ROUTES[path];
    if (!view) return go('#/masuk');
    mount(root, await view({ params }));
    return;
  }
  if (path === '/masuk' || path === '/daftar') return go('#/');
  const view = ROUTES[path];
  if (!view) return go('#/');
  const loading = el('div', { class: 'loading' }, 'Memuatkan…');
  mount(root, shell(loading, path));
  try {
    const content = await view({ params });
    if (seq !== renderSeq) return; // pengguna sudah ke halaman lain
    mount(document.getElementById('main'), content);
  } catch (e) {
    if (seq !== renderSeq) return;
    mount(document.getElementById('main'), el('div', { class: 'empty' }, el('p', {}, e.message || 'Ralat memuatkan halaman.')));
  }
}

window.addEventListener('hashchange', render);
window.addEventListener('rc:logout', () => {
  state.user = null;
  go('#/masuk');
});

(async function start() {
  try {
    await refreshMe();
  } catch {
    /* tiada sambungan: papar laman awam */
  }
  render();
})();
