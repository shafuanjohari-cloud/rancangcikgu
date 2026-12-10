import { api } from '../api.js';
import { el, pageHeader, card, busy, toast, empty, fmtDate, confirmDialog } from '../ui.js';
import { go } from '../app.js';

export async function rptView({ params }) {
  const { classes } = await api.get('/api/jadual');
  if (!classes.length) {
    return el('div', {}, pageHeader('RPT'), card(null, empty('Tambah kelas dalam Jadual Waktu dahulu.', el('a', { href: '#/jadual', class: 'btn btn-primary' }, 'Ke Jadual Waktu'))));
  }
  const classId = Number(params.get('kelas')) || classes[0].id;
  const data = await api.get(`/api/rpt/${classId}`);
  const { weeks, standards } = data;

  const picker = el(
    'select',
    { 'aria-label': 'Pilih kelas', onchange: (e) => go(`#/rpt?kelas=${e.target.value}`) },
    classes.map((c) => el('option', { value: c.id, selected: c.id === classId }, `${c.name} · ${c.subject_name}`))
  );

  const generate = (btn) => {
    const hasRpt = standards.some((s) => s.week_no);
    if (hasRpt && !confirmDialog('Jana semula akan menggantikan agihan RPT sedia ada bagi kelas ini. Teruskan?')) return;
    busy(btn, async () => {
      const r = await api.post(`/api/rpt/${classId}/generate`);
      toast(`${r.assigned} SP diagih ke minggu persekolahan.`);
      go(`#/rpt?kelas=${classId}&t=${Date.now()}`);
    });
  };

  const move = (std, select) =>
    busy(select, async () => {
      await api.put(`/api/rpt/${classId}/item`, { standard_id: std.id, week_no: select.value || null });
      std.week_no = select.value ? Number(select.value) : null;
      toast(select.value ? `${std.sp_code} dipindah ke M${select.value}.` : `${std.sp_code} dikeluarkan dari RPT.`);
      go(`#/rpt?kelas=${classId}&t=${Date.now()}`);
    });

  const weekSelect = (std) =>
    el(
      'select',
      { class: 'select-sm no-print', 'aria-label': `Minggu bagi ${std.sp_code}`, onchange: (e) => move(std, e.target) },
      el('option', { value: '' }, '—'),
      weeks.map((w) => el('option', { value: w.week_no, selected: w.week_no === std.week_no }, `M${w.week_no}`))
    );

  const spLine = (s) => el('div', { class: 'sp-line' }, el('span', { class: 'sp-code' }, s.sp_code), el('span', { class: 'sp-text' }, s.sp_text), weekSelect(s));

  const byWeek = new Map();
  for (const s of standards) if (s.week_no) (byWeek.get(s.week_no) || byWeek.set(s.week_no, []).get(s.week_no)).push(s);
  const unassigned = standards.filter((s) => !s.week_no);

  let body;
  if (!weeks.length) body = empty('Tetapkan Takwim dahulu.', el('a', { href: '#/takwim', class: 'btn btn-primary' }, 'Ke Takwim'));
  else if (!standards.length) body = empty('Subjek ini belum ada SK/SP.', el('a', { href: `#/subjek?id=${data.class.subject_id}`, class: 'btn btn-primary' }, 'Isi kurikulum'));
  else {
    body = el(
      'div',
      { class: 'table-wrap' },
      el(
        'table',
        { class: 'table rpt-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Minggu'), el('th', {}, 'Tarikh'), el('th', {}, 'Waktu'), el('th', {}, 'Tajuk / SK'), el('th', {}, 'Standard Pembelajaran'))),
        el(
          'tbody',
          {},
          weeks.map((w) => {
            const sps = byWeek.get(w.week_no) || [];
            const sk = [...new Set(sps.map((s) => `${s.sk_code} ${s.sk_title}`))];
            const topics = [...new Set(sps.map((s) => s.topic).filter(Boolean))];
            return el(
              'tr',
              { class: w.periods === 0 ? 'row-muted' : '' },
              el('td', { class: 'nowrap' }, el('strong', {}, `M${w.week_no}`)),
              el('td', { class: 'nowrap' }, fmtDate(w.monday)),
              el('td', {}, String(w.periods)),
              el('td', {}, topics.length ? el('div', { class: 'muted small' }, topics.join('; ')) : null, sk.map((t) => el('div', {}, t))),
              el('td', {}, sps.length ? sps.map(spLine) : el('span', { class: 'muted' }, w.periods === 0 ? 'Tiada waktu' : '—'))
            );
          })
        )
      )
    );
  }

  return el(
    'div',
    {},
    pageHeader(
      'Rancangan Pengajaran Tahunan',
      `${data.class.name} · ${data.class.subject_name}`,
      picker,
      el('button', { class: 'btn btn-primary no-print', onclick: (e) => generate(e.currentTarget) }, standards.some((s) => s.week_no) ? 'Jana semula' : 'Jana RPT automatik'),
      el('button', { class: 'btn btn-ghost no-print', onclick: () => window.print() }, 'Cetak')
    ),
    unassigned.length && weeks.length
      ? card(`SP belum dijadualkan (${unassigned.length})`, el('p', { class: 'muted small' }, 'SP ini tidak akan masuk ke RPH. Pilih minggu atau tekan Jana RPT.'), unassigned.map(spLine))
      : null,
    card(null, el('p', { class: 'muted small no-print' }, 'Agihan berwajaran bilangan waktu sebenar setiap minggu (minggu pendek akibat cuti mendapat kurang SP). Tukar minggu mana-mana SP dengan menu di sebelahnya.'), body)
  );
}
