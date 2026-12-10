import { api } from '../api.js';
import { el, pageHeader, card, busy, toast, rm, fmtDate } from '../ui.js';
import { go } from '../app.js';

export async function adminView({ params }) {
  const q = params.get('q') || '';
  const [stats, { users }] = await Promise.all([api.get('/api/admin/stats'), api.get(`/api/admin/users?q=${encodeURIComponent(q)}`)]);

  const setPlan = (u, body, btn) =>
    busy(btn, async () => {
      await api.put(`/api/admin/users/${u.id}`, body);
      toast('Dikemas kini.');
      go(`#/admin?q=${encodeURIComponent(q)}&t=${Date.now()}`);
    });

  const search = el('form', { class: 'row-form' }, el('input', { name: 'q', value: q, placeholder: 'Cari e-mel, nama atau sekolah', 'aria-label': 'Cari pengguna' }), el('button', { class: 'btn btn-ghost', type: 'submit' }, 'Cari'));
  search.addEventListener('submit', (e) => {
    e.preventDefault();
    go(`#/admin?q=${encodeURIComponent(search.q.value)}`);
  });

  const stat = (l, v) => el('div', { class: 'stat' }, el('span', { class: 'stat-v' }, String(v)), el('span', { class: 'stat-l' }, l));
  const isPro = (u) => u.plan === 'pro' && u.plan_expires_at && u.plan_expires_at > new Date().toISOString();

  return el(
    'div',
    {},
    pageHeader('Admin'),
    el('div', { class: 'stats' }, stat('Pengguna', stats.users), stat('Baharu (7 hari)', stats.users_7d), stat('Pro aktif', stats.pro), stat('Hasil kutipan', rm(stats.revenue_cents)), stat('RPH disimpan', stats.rph)),
    card(
      'Pengguna',
      search,
      el(
        'div',
        { class: 'table-wrap' },
        el(
          'table',
          { class: 'table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Nama'), el('th', {}, 'E-mel'), el('th', {}, 'Sekolah'), el('th', {}, 'Kelas'), el('th', {}, 'Pelan'), el('th', {}, 'Daftar'), el('th', {}, ''))),
          el(
            'tbody',
            {},
            users.map((u) =>
              el(
                'tr',
                {},
                el('td', {}, u.name, u.is_admin ? el('span', { class: 'badge' }, 'admin') : null),
                el('td', {}, u.email),
                el('td', {}, u.school),
                el('td', {}, String(u.classes)),
                el('td', {}, isPro(u) ? `Pro hingga ${fmtDate(u.plan_expires_at)}` : 'Percuma'),
                el('td', { class: 'nowrap' }, fmtDate(u.created_at)),
                el('td', { class: 'nowrap' }, el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => setPlan(u, { add_days: 30 }, e.currentTarget) }, '+30 hari'), el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => setPlan(u, { add_days: 365 }, e.currentTarget) }, '+1 tahun'), isPro(u) ? el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => setPlan(u, { plan: 'free' }, e.currentTarget) }, 'Tamatkan') : null)
              )
            )
          )
        )
      )
    )
  );
}
