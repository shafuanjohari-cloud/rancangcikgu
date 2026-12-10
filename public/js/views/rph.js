import { api } from '../api.js';
import { el, pageHeader, card, busy, toast, empty, fmtDate, dayOf } from '../ui.js';
import { go } from '../app.js';

const FIELDS = [
  ['tajuk', 'Tajuk', 1],
  ['sk', 'Standard Kandungan', 2],
  ['sp', 'Standard Pembelajaran', 3],
  ['objektif', 'Objektif Pembelajaran', 4],
  ['aktiviti', 'Aktiviti', 5],
  ['bbm', 'BBM / ABM', 2],
  ['pentaksiran', 'Pentaksiran', 2],
  ['refleksi', 'Refleksi', 3],
];

export async function rphView({ params }) {
  const week = params.get('minggu');
  const data = await api.get(`/api/rph${week ? `?week=${encodeURIComponent(week)}` : ''}`);

  if (!data.total_weeks) {
    return el('div', {}, pageHeader('RPH'), card(null, empty('Tetapkan Takwim dahulu.', el('a', { href: '#/takwim', class: 'btn btn-primary' }, 'Ke Takwim'))));
  }
  if (!data.week) return go('#/rph');

  const w = data.week;
  const nav = el(
    'div',
    { class: 'week-nav no-print' },
    el('button', { class: 'btn btn-ghost', disabled: w.week_no <= 1, onclick: () => go(`#/rph?minggu=${w.week_no - 1}`) }, '← Sebelum'),
    el('strong', {}, `Minggu ${w.week_no} / ${data.total_weeks}`),
    el('button', { class: 'btn btn-ghost', disabled: w.week_no >= data.total_weeks, onclick: () => go(`#/rph?minggu=${w.week_no + 1}`) }, 'Seterusnya →')
  );

  const drafts = data.entries.filter((e) => !e.saved).length;
  const saveAll = (btn) =>
    busy(btn, async () => {
      const r = await api.post('/api/rph/save-week', { week: w.week_no });
      toast(`${r.saved} RPH disimpan.`);
      go(`#/rph?minggu=${w.week_no}&t=${Date.now()}`);
    });

  const byDate = new Map();
  for (const e of data.entries) (byDate.get(e.date) || byDate.set(e.date, []).get(e.date)).push(e);

  const printHead = el(
    'div',
    { class: 'print-only print-head' },
    el('strong', {}, 'RANCANGAN PENGAJARAN HARIAN'),
    el('span', {}, `${data.teacher.name}${data.teacher.school ? ' · ' + data.teacher.school : ''}`),
    el('span', {}, `Minggu ${w.week_no} · ${fmtDate(w.school_days[0])} – ${fmtDate(w.school_days[w.school_days.length - 1])}`)
  );

  const body = data.entries.length
    ? [...byDate.entries()].map(([date, entries]) => el('section', { class: 'rph-day' }, el('h2', { class: 'rph-date' }, `${dayOf(date)}, ${fmtDate(date)}`), entries.map((e) => rphCard(e, data, w))))
    : [card(null, empty('Tiada waktu mengajar minggu ini. Semak Jadual Waktu atau cuti dalam Takwim.'))];

  return el(
    'div',
    { class: 'rph-page' },
    pageHeader(
      'Rancangan Pengajaran Harian',
      `${fmtDate(w.school_days[0])} – ${fmtDate(w.school_days[w.school_days.length - 1])}`,
      drafts ? el('button', { class: 'btn btn-primary no-print', onclick: (e) => saveAll(e.currentTarget) }, `Simpan semua draf (${drafts})`) : null,
      el('button', { class: 'btn btn-ghost no-print', onclick: () => window.print() }, 'Cetak / PDF')
    ),
    nav,
    printHead,
    body,
    data.plan !== 'pro' ? el('p', { class: 'print-only print-foot' }, `Disediakan dengan ${data.appName}`) : null
  );
}

function rphCard(e, data, w) {
  const inputs = {};
  const form = el(
    'form',
    { class: 'rph-form' },
    FIELDS.map(([key, label, rows]) => {
      const input = el('textarea', { name: key, rows: Math.min(rows, 6), value: e[key] || '', 'aria-label': label });
      inputs[key] = input;
      return el('label', { class: `rph-field rph-${key}` }, el('span', {}, label), input, el('div', { class: 'print-only print-val' }, e[key] || ''));
    }),
    el('div', { class: 'actions no-print' }, el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Simpan'), e.saved ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (ev) => reset(ev.currentTarget) }, 'Set semula dari RPT') : null)
  );
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const body = { slot_id: e.slot_id, date: e.date };
    for (const [k, input] of Object.entries(inputs)) body[k] = input.value;
    busy(form.querySelector('button[type=submit]'), async () => {
      await api.put('/api/rph', body);
      toast('RPH disimpan.');
      badge.textContent = 'Disimpan';
      badge.className = 'badge badge-ok';
    });
  });
  // Tandakan perubahan belum disimpan.
  form.addEventListener('input', () => {
    badge.textContent = 'Belum disimpan';
    badge.className = 'badge badge-warn';
  });

  function reset(btn) {
    busy(btn, async () => {
      await api.del('/api/rph', { slot_id: e.slot_id, date: e.date });
      go(`#/rph?minggu=${w.week_no}&t=${Date.now()}`);
    });
  }

  const badge = el('span', { class: `badge no-print ${e.saved ? 'badge-ok' : 'badge-warn'}` }, e.saved ? 'Disimpan' : 'Draf');
  return el(
    'article',
    { class: 'card rph-card' },
    el('header', { class: 'rph-head' }, el('div', {}, el('strong', {}, e.class_name), ' · ', e.subject_name), el('div', { class: 'muted' }, `${e.start_time}–${e.end_time}`), badge),
    e.rpt_missing ? el('p', { class: 'warn no-print' }, `RPT belum dijana untuk ${e.class_name}, jadi SK/SP tidak dapat diisi. `, el('a', { href: `#/rpt?kelas=${e.class_id}` }, 'Jana RPT kelas ini →')) : null,
    form
  );
}
