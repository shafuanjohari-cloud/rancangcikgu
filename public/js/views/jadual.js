import { api } from '../api.js';
import { el, pageHeader, card, field, formData, busy, toast, empty, DAY_NAMES, confirmDialog } from '../ui.js';
import { go, state } from '../app.js';

export async function jadualView() {
  const [{ classes, slots }, { subjects }] = await Promise.all([api.get('/api/jadual'), api.get('/api/subjects')]);
  const classById = new Map(classes.map((c) => [c.id, c]));

  if (!subjects.length) {
    return el('div', {}, pageHeader('Jadual Waktu'), card(null, empty('Tambah sekurang-kurangnya satu subjek dahulu.', el('a', { href: '#/kurikulum', class: 'btn btn-primary' }, 'Ke Kurikulum'))));
  }

  // ---- Tambah kelas ----
  const classForm = el(
    'form',
    { class: 'row-form' },
    field('Nama kelas', el('input', { name: 'name', required: true, maxlength: 60, placeholder: 'cth: 4 Bestari' })),
    field('Subjek', el('select', { name: 'subject_id', required: true }, subjects.map((s) => el('option', { value: s.id }, s.name)))),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Tambah kelas')
  );
  classForm.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(classForm.querySelector('button'), async () => {
      try {
        await api.post('/api/classes', formData(classForm));
      } catch (err) {
        if (err.status === 402) {
          toast(err.message, 'err');
          return go('#/langganan');
        }
        throw err;
      }
      toast('Kelas ditambah.');
      go('#/jadual');
    });
  });

  const removeClass = (c, btn) => {
    if (!confirmDialog(`Padam kelas ${c.name}? Slot jadual, RPT dan RPH kelas ini juga dipadam.`)) return;
    busy(btn, async () => {
      await api.del(`/api/classes/${c.id}`);
      go('#/jadual');
    });
  };

  // ---- Tambah slot ----
  const slotForm = el(
    'form',
    { class: 'row-form' },
    field('Kelas', el('select', { name: 'class_id', required: true }, classes.map((c) => el('option', { value: c.id }, `${c.name} · ${c.subject_name}`)))),
    field('Hari', el('select', { name: 'day', required: true }, [1, 2, 3, 4, 5, 6, 7].map((d) => el('option', { value: d }, DAY_NAMES[d])))),
    field('Mula', el('input', { type: 'time', name: 'start_time', required: true, value: '07:30' })),
    field('Tamat', el('input', { type: 'time', name: 'end_time', required: true, value: '08:30' })),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Tambah waktu')
  );
  slotForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = formData(slotForm);
    busy(slotForm.querySelector('button'), async () => {
      await api.post('/api/slots', { ...d, day: Number(d.day) });
      toast('Waktu ditambah.');
      go('#/jadual');
    });
  });

  const removeSlot = (s, btn) =>
    busy(btn, async () => {
      await api.del(`/api/slots/${s.id}`);
      go('#/jadual');
    });

  const days = [1, 2, 3, 4, 5].concat(slots.some((s) => s.day > 5) ? [6, 7] : []);
  const grid = el(
    'div',
    { class: 'timetable' },
    days.map((d) =>
      el(
        'div',
        { class: 'tt-day' },
        el('h3', {}, DAY_NAMES[d]),
        slots
          .filter((s) => s.day === d)
          .map((s) => {
            const c = classById.get(s.class_id);
            return el('div', { class: 'tt-slot' }, el('span', { class: 'tt-time' }, `${s.start_time}–${s.end_time}`), el('strong', {}, c?.name), el('small', {}, c?.subject_name), el('button', { class: 'tt-x', title: 'Buang waktu ini', 'aria-label': 'Buang waktu ini', onclick: (e) => removeSlot(s, e.currentTarget) }, '×'));
          })
      )
    )
  );

  const limitNote = state.user.plan === 'pro' ? null : el('p', { class: 'muted small' }, `Pelan Percuma: ${classes.length}/${state.limits.freeClassLimit} kelas. `, el('a', { href: '#/langganan' }, 'Naik taraf ke Pro'), ' untuk kelas tanpa had.');

  return el(
    'div',
    {},
    pageHeader('Jadual Waktu', 'Setiap kelas mengikut satu subjek. Satu kelas yang belajar dua subjek dengan anda = dua kelas.'),
    card(
      'Kelas',
      limitNote,
      classes.length ? el('ul', { class: 'list' }, classes.map((c) => el('li', {}, el('span', {}, el('strong', {}, c.name), ' ', el('span', { class: 'muted' }, c.subject_name)), el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => removeClass(c, e.currentTarget) }, 'Padam')))) : empty('Belum ada kelas.'),
      classForm
    ),
    classes.length ? card('Waktu mengajar', slotForm, grid) : null
  );
}
