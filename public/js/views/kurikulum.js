import { api } from '../api.js';
import { el, pageHeader, card, field, formData, busy, toast, empty, confirmDialog } from '../ui.js';
import { go } from '../app.js';

const FORMAT_HINT =
  'Satu baris = satu SP. Lajur dipisah TAB (tampal terus dari Excel) atau tanda |\nTajuk | Kod SK | Tajuk SK | Kod SP | Pernyataan SP\nKosongkan Tajuk / Kod SK / Tajuk SK jika sama dengan baris di atas.';

export async function kurikulumView() {
  const { subjects } = await api.get('/api/subjects');
  const form = el(
    'form',
    { class: 'stack' },
    field('Nama subjek', el('input', { name: 'name', required: true, maxlength: 120, placeholder: 'cth: Matematik Tahun 4' })),
    field('Senarai SK & SP', el('textarea', { name: 'text', rows: 8, class: 'mono', placeholder: 'Tajuk | 1.1 | Nilai Nombor | 1.1.1 | Menamakan nombor hingga 100 000.' }), FORMAT_HINT),
    el('div', { class: 'actions' }, el('button', { class: 'btn btn-primary', type: 'submit' }, 'Simpan subjek'), el('button', { class: 'btn btn-ghost', type: 'button', onclick: (e) => addSample(e.currentTarget) }, 'Cuba dengan data contoh'))
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('button[type=submit]'), async () => {
      const r = await api.post('/api/subjects', formData(form));
      toast(`Subjek disimpan (${r.sp_count} SP).`);
      go(`#/subjek?id=${r.id}`);
    });
  });

  async function addSample(btn) {
    await busy(btn, async () => {
      const r = await api.post('/api/subjects', { name: 'Subjek Contoh', sample: true });
      toast('Subjek contoh ditambah. Gantikan dengan DSKP sebenar bila sedia.');
      go(`#/subjek?id=${r.id}`);
    });
  }

  return el(
    'div',
    {},
    pageHeader('Kurikulum', 'Senarai SK & SP bagi setiap subjek. Ini paksi kepada RPT dan RPH.'),
    card(
      'Subjek anda',
      subjects.length
        ? el('ul', { class: 'list' }, subjects.map((s) => el('li', {}, el('a', { href: `#/subjek?id=${s.id}` }, s.name), el('span', { class: 'muted' }, `${s.sp_count} SP`))))
        : empty('Belum ada subjek. Tambah di bawah.')
    ),
    card('Tambah subjek', form)
  );
}

export async function subjectView({ params }) {
  const id = params.get('id');
  const { subject, standards } = await api.get(`/api/subjects/${encodeURIComponent(id)}`);
  const asText = standards.map((s) => [s.topic, s.sk_code, s.sk_title, s.sp_code, s.sp_text].join(' | ')).join('\n');

  const form = el(
    'form',
    { class: 'stack' },
    field('Nama subjek', el('input', { name: 'name', required: true, maxlength: 120, value: subject.name })),
    field('Senarai SK & SP', el('textarea', { name: 'text', rows: 14, class: 'mono', value: asText }), FORMAT_HINT),
    el('p', { class: 'warn' }, 'Menyimpan senarai baharu akan mengosongkan RPT kelas yang menggunakan subjek ini. Jana semula RPT selepas itu.'),
    el('div', { class: 'actions' }, el('button', { class: 'btn btn-primary', type: 'submit' }, 'Simpan perubahan'), el('button', { class: 'btn btn-danger', type: 'button', onclick: (e) => remove(e.currentTarget) }, 'Padam subjek'))
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = formData(form);
    const unchanged = d.text.trim() === asText.trim();
    busy(form.querySelector('button[type=submit]'), async () => {
      await api.put(`/api/subjects/${subject.id}`, unchanged ? { name: d.name } : d);
      toast('Disimpan.');
      go(`#/subjek?id=${subject.id}`);
    });
  });

  async function remove(btn) {
    if (!confirmDialog(`Padam "${subject.name}"? Kelas, RPT dan RPH berkaitan juga akan dipadam.`)) return;
    await busy(btn, async () => {
      await api.del(`/api/subjects/${subject.id}`);
      toast('Subjek dipadam.');
      go('#/kurikulum');
    });
  }

  let lastSk = null;
  const rows = standards.map((s) => {
    const showSk = s.sk_code !== lastSk;
    lastSk = s.sk_code;
    return el('tr', {}, el('td', {}, showSk ? s.topic : ''), el('td', {}, showSk ? `${s.sk_code} ${s.sk_title}` : ''), el('td', { class: 'nowrap' }, s.sp_code), el('td', {}, s.sp_text));
  });

  return el(
    'div',
    {},
    pageHeader(subject.name, `${standards.length} Standard Pembelajaran`, el('a', { href: '#/kurikulum', class: 'btn btn-ghost' }, '← Semua subjek')),
    card(
      'SK & SP',
      standards.length
        ? el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Tajuk'), el('th', {}, 'Standard Kandungan'), el('th', {}, 'Kod'), el('th', {}, 'Standard Pembelajaran'))), el('tbody', {}, rows)))
        : empty('Tiada SP lagi. Tampal senarai di bawah.')
    ),
    card('Sunting', form)
  );
}
