import { el, pageHeader, card } from '../ui.js';
import { state, refreshMe } from '../app.js';

export async function dashboardView() {
  await refreshMe();
  const c = state.counts;
  const steps = [
    { done: c.subjects > 0, title: 'Kurikulum', text: 'Tambah subjek dan tampal senarai SK/SP.', href: '#/kurikulum' },
    { done: c.takwim > 0, title: 'Takwim', text: 'Tetapkan tarikh mula & tamat sesi serta cuti.', href: '#/takwim' },
    { done: c.classes > 0 && c.slots > 0, title: 'Jadual Waktu', text: 'Tambah kelas dan waktu mengajar.', href: '#/jadual' },
    { done: c.rpt > 0, title: 'RPT', text: 'Jana agihan SP ke minggu persekolahan.', href: '#/rpt' },
    { done: false, title: 'RPH', text: 'Semak, sunting dan cetak RPH minggu ini.', href: '#/rph' },
  ];
  const doneCount = steps.slice(0, 4).filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return el(
    'div',
    {},
    pageHeader(`Selamat datang, ${state.user.name.split(' ')[0]}`, state.user.school || 'Lengkapkan persediaan di bawah untuk mula.'),
    card(
      `Persediaan (${doneCount}/4)`,
      el('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': doneCount, 'aria-valuemin': 0, 'aria-valuemax': 4 }, el('span', { class: `progress-bar p${doneCount}` })),
      el(
        'ol',
        { class: 'checklist' },
        steps.map((s) =>
          el('li', { class: s.done ? 'done' : s === next ? 'current' : '' }, el('a', { href: s.href }, el('strong', {}, s.title), el('span', {}, s.text)), el('span', { class: 'tick', 'aria-label': s.done ? 'Siap' : 'Belum' }, s.done ? '✓' : ''))
        )
      )
    ),
    el(
      'div',
      { class: 'stats' },
      stat('Subjek', c.subjects),
      stat('Kelas', c.classes, state.user.plan === 'pro' ? null : `had ${state.limits.freeClassLimit}`),
      stat('Waktu seminggu', c.slots),
      stat('SP dalam RPT', c.rpt)
    )
  );
}

function stat(label, value, sub) {
  return el('div', { class: 'stat' }, el('span', { class: 'stat-v' }, String(value ?? 0)), el('span', { class: 'stat-l' }, label), sub ? el('small', { class: 'muted' }, sub) : null);
}
