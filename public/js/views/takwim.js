import { api } from '../api.js';
import { el, pageHeader, card, field, formData, busy, toast, empty, fmtDate } from '../ui.js';
import { go } from '../app.js';

export async function takwimView() {
  const { takwim, holidays, weeks } = await api.get('/api/takwim');

  const sesi = el(
    'form',
    { class: 'row-form' },
    field('Tarikh mula sesi', el('input', { type: 'date', name: 'start_date', required: true, value: takwim?.start_date || '' })),
    field('Tarikh tamat sesi', el('input', { type: 'date', name: 'end_date', required: true, value: takwim?.end_date || '' })),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Simpan')
  );
  sesi.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(sesi.querySelector('button'), async () => {
      await api.put('/api/takwim', formData(sesi));
      toast('Takwim disimpan.');
      go('#/takwim');
    });
  });

  const cuti = el(
    'form',
    { class: 'row-form' },
    field('Nama cuti / peristiwa', el('input', { name: 'name', required: true, maxlength: 120, placeholder: 'cth: Cuti Penggal 1' })),
    field('Dari', el('input', { type: 'date', name: 'start_date', required: true })),
    field('Hingga', el('input', { type: 'date', name: 'end_date' }), 'Kosongkan jika satu hari.'),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Tambah')
  );
  cuti.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(cuti.querySelector('button'), async () => {
      await api.post('/api/holidays', formData(cuti));
      toast('Cuti ditambah.');
      go('#/takwim');
    });
  });

  const removeHoliday = (h, btn) =>
    busy(btn, async () => {
      await api.del(`/api/holidays/${h.id}`);
      go('#/takwim');
    });

  return el(
    'div',
    {},
    pageHeader('Takwim', 'Minggu persekolahan dikira daripada tarikh sesi, tolak cuti. Minggu yang semuanya cuti tidak dinomborkan.'),
    card('Sesi persekolahan', sesi),
    card(
      'Cuti & hari tiada PdP',
      el('p', { class: 'muted small' }, 'Masukkan cuti penggal, cuti umum, cuti peristiwa dan hari peperiksaan yang tiada PdP. Rujuk Kalendar Akademik rasmi negeri anda.'),
      cuti,
      holidays.length
        ? el('ul', { class: 'list' }, holidays.map((h) => el('li', {}, el('span', {}, el('strong', {}, h.name), ' ', el('span', { class: 'muted' }, h.start_date === h.end_date ? fmtDate(h.start_date) : `${fmtDate(h.start_date)} – ${fmtDate(h.end_date)}`)), el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => removeHoliday(h, e.currentTarget) }, 'Buang'))))
        : empty('Tiada cuti dimasukkan.')
    ),
    card(
      `Minggu persekolahan (${weeks.length})`,
      weeks.length
        ? el('div', { class: 'week-grid' }, weeks.map((w) => el('div', { class: `week-chip ${w.school_days.length < 5 ? 'short' : ''}` }, el('strong', {}, `M${w.week_no}`), el('span', {}, fmtDate(w.monday)), el('small', {}, `${w.school_days.length} hari`))))
        : empty('Tetapkan tarikh sesi untuk melihat minggu persekolahan.')
    )
  );
}
