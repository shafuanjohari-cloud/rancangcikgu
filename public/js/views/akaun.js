import { api } from '../api.js';
import { el, pageHeader, card, field, formData, busy, toast, rm, fmtDate, confirmDialog } from '../ui.js';
import { go, refreshMe, state } from '../app.js';

export async function langgananView({ params }) {
  const status = params.get('status');
  if (status === 'paid') toast('Bayaran berjaya. Terima kasih! Pelan Pro kini aktif.');
  else if (status === 'failed') toast('Bayaran tidak berjaya.', 'err');
  else if (status === 'pending') toast('Bayaran belum disahkan. Tekan "Semak status bayaran" sebentar lagi.', 'warn');
  await refreshMe();
  const b = await api.get('/api/billing');

  const phone = el('input', { name: 'phone', type: 'tel', required: true, placeholder: '0123456789', autocomplete: 'tel' });
  const pay = (pkg, btn) => {
    if (!phone.reportValidity()) return;
    busy(btn, async () => {
      const r = await api.post('/api/billing/checkout', { package: pkg, phone: phone.value });
      window.location.href = r.url;
    });
  };

  const current =
    b.plan === 'pro'
      ? el('p', {}, el('span', { class: 'badge badge-pro' }, 'Pro'), ` aktif hingga ${fmtDate(b.plan_expires_at)}. Pembelian baharu akan menyambung tarikh ini.`)
      : el('p', {}, el('span', { class: 'badge' }, 'Percuma'), ` Had ${b.freeClassLimit} kelas, cetakan dengan nota kaki.`);

  const pkgCard = (pkg, note) => {
    const p = b.prices[pkg];
    return el('div', { class: `price-card ${pkg === 'yearly' ? 'featured' : ''}` }, el('h3', {}, p.label), el('p', { class: 'price' }, rm(p.cents)), el('p', { class: 'muted small' }, `${p.days} hari akses${note ? ' · ' + note : ''}`), el('button', { class: 'btn btn-primary', disabled: !b.enabled, onclick: (e) => pay(pkg, e.currentTarget) }, 'Bayar sekarang'));
  };

  const saving = Math.round(100 - (b.prices.yearly.cents / (b.prices.monthly.cents * 12)) * 100);
  const hasPending = b.history.some((h) => h.status === 'pending');

  const refresh = (btn) =>
    busy(btn, async () => {
      const r = await api.post('/api/billing/refresh');
      if (r.paid) go(`#/langganan?status=paid&t=${Date.now()}`);
      else toast('Belum ada bayaran baharu yang disahkan. Jika anda baru bayar, cuba lagi sebentar.', 'warn');
    });

  const STATUS = { paid: 'Berjaya', pending: 'Belum selesai', failed: 'Gagal' };
  const historyRow = (h) =>
    el(
      'tr',
      {},
      el('td', { class: 'mono' }, h.order_ref),
      el('td', {}, b.prices[h.package]?.label || h.package),
      el('td', {}, rm(h.amount_cents)),
      el('td', {}, STATUS[h.status] || h.status, h.status === 'pending' && h.payment_url ? [' · ', el('a', { href: h.payment_url, rel: 'noopener' }, 'Teruskan bayar')] : null),
      el('td', {}, fmtDate(h.paid_at || h.created_at))
    );

  return el(
    'div',
    {},
    pageHeader('Langganan', 'Bayaran sekali melalui BCL.my (FPX, DuitNow, kad atau e-dompet). Tiada pembaharuan automatik.'),
    card('Pelan semasa', current),
    card(
      'Naik taraf ke Pro',
      b.enabled ? null : el('p', { class: 'warn' }, 'Pembayaran belum diaktifkan oleh admin.'),
      field('No. telefon (untuk resit bayaran)', phone),
      el('div', { class: 'price-grid' }, pkgCard('monthly'), pkgCard('yearly', saving > 0 ? `jimat ${saving}%` : ''))
    ),
    b.history.length
      ? card(
          'Sejarah bayaran',
          hasPending && b.enabled ? el('p', { class: 'small' }, 'Sudah bayar tetapi pelan belum bertukar? ', el('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => refresh(e.currentTarget) }, 'Semak status bayaran')) : null,
          el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Rujukan'), el('th', {}, 'Pakej'), el('th', {}, 'Jumlah'), el('th', {}, 'Status'), el('th', {}, 'Tarikh'))), el('tbody', {}, b.history.map(historyRow))))
        )
      : null
  );
}

export async function akaunView() {
  await refreshMe();
  const u = state.user;

  const profile = el('form', { class: 'stack' }, field('E-mel', el('input', { value: u.email, disabled: true })), field('Nama penuh', el('input', { name: 'name', required: true, maxlength: 120, value: u.name })), field('Sekolah', el('input', { name: 'school', maxlength: 160, value: u.school })), el('button', { class: 'btn btn-primary', type: 'submit' }, 'Simpan profil'));
  profile.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(profile.querySelector('button'), async () => {
      await api.put('/api/me', formData(profile));
      toast('Profil disimpan.');
      go('#/akaun');
    });
  });

  const pw = el('form', { class: 'stack' }, field('Kata laluan semasa', el('input', { name: 'current', type: 'password', required: true, autocomplete: 'current-password' })), field('Kata laluan baharu', el('input', { name: 'next', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })), el('button', { class: 'btn btn-primary', type: 'submit' }, 'Tukar kata laluan'));
  pw.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(pw.querySelector('button'), async () => {
      await api.post('/api/me/password', formData(pw));
      pw.reset();
      toast('Kata laluan ditukar. Peranti lain telah dilog keluar.');
    });
  });

  const del = el('form', { class: 'stack' }, el('p', { class: 'muted small' }, 'Semua data anda (kurikulum, takwim, jadual, RPT, RPH) akan dipadam serta-merta dan tidak boleh dipulihkan. Rekod bayaran dikekalkan untuk tujuan perakaunan.'), field('Kata laluan', el('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })), el('button', { class: 'btn btn-danger', type: 'submit' }, 'Padam akaun saya'));
  del.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!confirmDialog('Padam akaun dan semua data secara kekal?')) return;
    busy(del.querySelector('button'), async () => {
      await api.del('/api/me', formData(del));
      state.user = null;
      go('#/');
    });
  });

  return el('div', {}, pageHeader('Akaun'), card('Profil', profile), card('Kata laluan', pw), card('Padam akaun', del));
}
